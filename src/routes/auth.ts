// src/routes/auth.ts
import { v4 as uuid } from "uuid";
import QRCode from "qrcode";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import jwt from "jsonwebtoken";
import passport from "../lib/passport.js";
import crypto from "crypto";
const router = Router();
import { createAccessToken, createRefreshToken, verifyRefreshToken, getRefreshTokenExpiry } from "../utils/jwt.js";
import { requireAuth } from "../middleware/auth.js";
import { generateDeviceFingerprint, getDeviceName, getIpAddress } from "../utils/deviceFingerprint.js";
import { emitToUser, SessionEvents } from "../lib/websocket.js";

function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

router.get("/success", (_req: Request, res: Response) => {
    res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Login Successful - QR Auth</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .card {
            background: white;
            padding: 40px;
            border-radius: 20px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            max-width: 450px;
            width: 100%;
            text-align: center;
        }
        .logo { font-size: 80px; margin-bottom: 20px; animation: bounce 1s ease; }
        @keyframes bounce {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-20px); }
        }
        h1 { color: #1a202c; font-size: 28px; margin-bottom: 10px; }
        p { color: #718096; margin-bottom: 30px; line-height: 1.6; }
        .success-box {
            background: #d1fae5;
            color: #065f46;
            padding: 20px;
            border-radius: 12px;
            margin-bottom: 20px;
            font-weight: 600;
        }
    </style>
</head>
<body>
    <div class="card">
        <div class="logo">✅</div>
        <h1>Login Successful!</h1>
        <div class="success-box">You have been authenticated successfully</div>
        <p>You can now close this window and return to your device.</p>
    </div>
</body>
</html>
  `);
});

router.get("/qr", async (_req, res) => {
    const sessionId = uuid();

    await prisma.qRSession.create({
        data: {
            id: sessionId,
            expiresAt: new Date(Date.now() + 2 * 60 * 1000),
        },
    });

    const qrUrl = `${process.env.BASE_URL}/auth/qr/approve?session=${sessionId}`;
    const qrImage = await QRCode.toDataURL(qrUrl);

    res.json({ sessionId, qrImage });
});

router.get("/qr/approve", (req, res, next) => {
    const sessionId = req.query.session as string;
    if (!sessionId) return res.status(400).send("Missing session");

    passport.authenticate("google", {
        scope: ["profile", "email"],
        state: `qr:${sessionId}`,
    })(req, res, next);
});


// --- Approve QR session ---
router.post("/qr/approve", async (req: Request, res: Response) => {
    try {
        const { sessionId, userId } = req.body as { sessionId: string; userId: string };

        const session = await prisma.qRSession.findUnique({ where: { id: sessionId } });
        if (!session || session.status !== "PENDING") {
            return res.status(400).json({ error: "Invalid session" });
        }

        await prisma.qRSession.update({
            where: { id: sessionId },
            data: { status: "APPROVED", userId },
        });

        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to approve session" });
    }
});

// --- Check QR login status ---
router.get("/qr/status/:id", async (req, res) => {
    const qrSession = await prisma.qRSession.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });

    if (!qrSession) return res.json({ status: "EXPIRED" });
    if (qrSession.status !== "APPROVED") return res.json({ status: qrSession.status });

    // Create session with device tracking
    const deviceFingerprint = generateDeviceFingerprint(req);
    const deviceName = getDeviceName(req);
    const ipAddress = getIpAddress(req);

    // Check for single-device mode
    const singleDeviceMode = process.env.SINGLE_DEVICE_MODE === "true";
    if (singleDeviceMode) {
        // Revoke all existing sessions for this user
        await prisma.session.updateMany({
            where: { userId: qrSession.userId!, isActive: true },
            data: { isActive: false, revokedAt: new Date() },
        });
    }

    const session = await prisma.session.create({
        data: {
            userId: qrSession.userId!,
            userAgent: req.headers["user-agent"],
            ipAddress,
            deviceFingerprint,
            deviceName,
        },
    });

    // Create tokens
    const accessToken = createAccessToken(qrSession.userId!, session.id);
    const refreshToken = createRefreshToken(qrSession.userId!, session.id);

    // Store refresh token
    await prisma.refreshToken.create({
        data: {
            tokenHash: hashToken(refreshToken),
            userId: qrSession.userId!,
            sessionId: session.id,
            expiresAt: getRefreshTokenExpiry(),
        },
    });

    // Notify via WebSocket
    emitToUser(qrSession.userId!, SessionEvents.SESSION_CREATED, {
        sessionId: session.id,
        deviceName,
    });

    res.json({
        status: "APPROVED",
        accessToken,
        refreshToken,
        user: {
            id: qrSession.user!.id,
            name: qrSession.user!.name,
            email: qrSession.user!.email,
            provider: qrSession.user!.provider,
        },
    });
});

// --- Refresh access token with rotation ---
router.post("/refresh", async (req: Request, res: Response) => {
    try {
        const { refreshToken } = req.body as { refreshToken: string };

        const hashed = hashToken(refreshToken);

        const stored = await prisma.refreshToken.findUnique({
            where: { tokenHash: hashed },
            include: { session: true },
        });

        if (!stored || stored.revoked) {
            return res.status(401).json({ error: "Invalid refresh token" });
        }

        // Check if token is expired
        if (stored.expiresAt < new Date()) {
            return res.status(401).json({ error: "Refresh token expired" });
        }

        // Check if session is still active
        if (!stored.session || !stored.session.isActive) {
            return res.status(401).json({ error: "Session expired" });
        }

        // Verify token signature
        const payload = verifyRefreshToken(refreshToken);

        // Revoke old refresh token
        await prisma.refreshToken.update({
            where: { id: stored.id },
            data: { revoked: true },
        });

        // Create new tokens (rotation)
        const newAccessToken = createAccessToken(payload.userId, payload.sessionId);
        const newRefreshToken = createRefreshToken(payload.userId, payload.sessionId);

        // Store new refresh token
        await prisma.refreshToken.create({
            data: {
                tokenHash: hashToken(newRefreshToken),
                userId: payload.userId,
                sessionId: payload.sessionId,
                expiresAt: getRefreshTokenExpiry(),
            },
        });

        // Update session activity
        await prisma.session.update({
            where: { id: payload.sessionId },
            data: { lastActivityAt: new Date() },
        });

        // Notify via WebSocket
        emitToUser(payload.userId, SessionEvents.TOKEN_REFRESHED, {
            sessionId: payload.sessionId,
        });

        res.json({
            accessToken: newAccessToken,
            refreshToken: newRefreshToken,
        });
    } catch (err) {
        console.error(err);
        res.status(401).json({ error: "Invalid refresh token" });
    }
});

router.get(
    "/google/callback",
    passport.authenticate("google", { failureRedirect: "/auth/failure" }),
    async (req, res) => {
        const state = req.query.state as string;
        if (!state) return res.send("Missing state");

        // --- QR FLOW ---
        if (state.startsWith("qr:")) {
            const qrSessionId = state.replace("qr:", "");

            if (!req.user || !(req.user as any).id) {
                return res.status(401).send("User not authenticated");
            }

            await prisma.qRSession.update({
                where: { id: qrSessionId },
                data: {
                    status: "APPROVED",
                    userId: (req.user as any).id,
                },
            });

            return res.redirect("/auth/success");
        }

        // --- DEVICE FLOW ---
        if (state.startsWith("device:")) {
            const deviceCode = state.replace("device:", "");

            if (!req.user || !(req.user as any).id) {
                return res.status(401).send("User not authenticated");
            }

            await prisma.deviceAuthorization.update({
                where: { deviceCode },
                data: {
                    userId: (req.user as any).id,
                    status: "APPROVED",
                },
            });

            return res.send(`
                <h3>Device Authorized ✅</h3>
                <p>You can return to your device.</p>
            `);
        }

        res.send("Invalid auth state");
    }
);

router.get("/google", (req, res, next) => {
    const deviceCode = req.query.device_code as string;
    if (!deviceCode) return res.status(400).send("Missing device_code");

    passport.authenticate("google", {
        scope: ["profile", "email"],
        state: `device:${deviceCode}`,
        prompt: "select_account",
    })(req, res, next);
});

router.get("/failure", (_req, res) => {
    res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Authentication Failed - QR Auth</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .card {
            background: white;
            padding: 40px;
            border-radius: 20px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            max-width: 450px;
            width: 100%;
            text-align: center;
        }
        .logo { font-size: 80px; margin-bottom: 20px; }
        h1 { color: #1a202c; font-size: 28px; margin-bottom: 10px; }
        p { color: #718096; margin-bottom: 30px; line-height: 1.6; }
        .error-box {
            background: #fee2e2;
            color: #991b1b;
            padding: 20px;
            border-radius: 12px;
            margin-bottom: 20px;
            font-weight: 600;
        }
        .btn {
            width: 100%;
            padding: 16px;
            border: none;
            border-radius: 12px;
            font-size: 16px;
            font-weight: 600;
            cursor: pointer;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            text-decoration: none;
            display: inline-block;
        }
    </style>
</head>
<body>
    <div class="card">
        <div class="logo">❌</div>
        <h1>Authentication Failed</h1>
        <div class="error-box">Unable to complete authentication</div>
        <p>Please try scanning the QR code again or contact support if the issue persists.</p>
        <a href="/" class="btn">Try Again</a>
    </div>
</body>
</html>
  `);
});

// --- Get user profile (requires access token) ---
router.get("/me", async (req: Request, res: Response) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader) return res.sendStatus(401);

        const token = authHeader.split(" ")[1];
        const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET!) as { userId: string };
        const user = await prisma.user.findUnique({ where: { id: payload.userId } });
        if (!user) return res.sendStatus(404);

        res.json({ user });
    } catch (err) {
        res.sendStatus(401);
    }
});

// --- Logout route ---
router.post("/logout", requireAuth, async (req, res) => {
    await prisma.session.update({
        where: { id: req.sessionId },
        data: {
            isActive: false,
            revokedAt: new Date(),
        },
    });

    res.json({ success: true });
});

export default router;