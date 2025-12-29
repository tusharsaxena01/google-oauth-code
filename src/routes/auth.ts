// src/routes/auth.ts
import { v4 as uuid } from "uuid";
import QRCode from "qrcode";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import jwt from "jsonwebtoken";
import passport from "../lib/passport.js";
import crypto from "crypto";
const router = Router();

function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
}
// --- Helper functions ---
const createAccessToken = (userId: string) => {
    return jwt.sign({ userId }, process.env.JWT_ACCESS_SECRET!, { expiresIn: "15m" });
};

const createRefreshToken = (userId: string) => {
    return jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET!, { expiresIn: "7d" });
};

router.get("/success", (_req: Request, res: Response) => {
    res.send(`
    <h2>Login successful!</h2>
    <p>You can now return to your computer to complete QR login.</p>
  `);
});


// --- Generate QR code ---
router.get("/qr", async (req: Request, res: Response) => {
    try {
        const sessionId = uuid();

        await prisma.qRSession.create({
            data: {
                id: sessionId,
                expiresAt: new Date(Date.now() + 2 * 60 * 1000), // 2 min expiry
                status: "PENDING",
            },
        });

        const qrUrl = `${process.env.BASE_URL}/auth/qr/approve?session=${sessionId}`;
        const qrImage = await QRCode.toDataURL(qrUrl);

        res.json({ sessionId, qrImage });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to generate QR code" });
    }
});


router.get("/qr/approve", (req, res, next) => {
    const sessionId = req.query.session as string;
    if (!sessionId) return res.status(400).send("Session ID missing");

    // Pass sessionId as state in OAuth
    passport.authenticate("google", {
        scope: ["profile", "email"],
        state: sessionId, // <-- this will be sent back in callback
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
router.get("/qr/status/:id", async (req: Request, res: Response) => {
    try {
        const session = await prisma.qRSession.findUnique({
            where: { id: req.params.id },
            include: { user: true },
        });

        if (!session) return res.sendStatus(404);
        if (session.status !== "APPROVED") {
            return res.json({ status: session.status });
        }

        const accessToken = createAccessToken(session.userId!);
        const refreshToken = createRefreshToken(session.userId!);

        await prisma.refreshToken.create({
            data: {
                tokenHash: hashToken(refreshToken),
                userId: session.userId!,
            },
        });

        res.json({
            status: "APPROVED",
            accessToken,
            refreshToken,
            user: session.user,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch session status" });
    }
});

// --- Refresh access token ---
router.post("/refresh", async (req: Request, res: Response) => {
    try {
        const { refreshToken } = req.body as { refreshToken: string };

        const hashed = hashToken(refreshToken);

        const stored = await prisma.refreshToken.findUnique({
            where: { tokenHash: hashed },
        });

        if (!stored || stored.revoked) return res.sendStatus(401);

        const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!) as { userId: string };
        const newAccessToken = createAccessToken(payload.userId);

        res.json({ accessToken: newAccessToken });
    } catch (err) {
        console.error(err);
        res.sendStatus(401);
    }
});


// OAuth callback
router.get("/google/callback", (req: Request, res: Response, next) => {
    passport.authenticate(
        "google",
        { session: false },
        async (err, user, info) => {
            // ❌ OAuth error (Google / Passport failure)
            if (err) {
                console.error("OAuth error:", err);
                return res.status(500).send("Authentication failed. Please try again.");
            }

            // ❌ User denied access or invalid login
            if (!user) {
                console.warn("OAuth failed:", info);
                return res.status(401).send("Authentication was cancelled or failed.");
            }

            try {
                const sessionId = req.query.state as string;

                if (!sessionId) {
                    return res.status(400).send("Invalid QR session.");
                }

                await prisma.qRSession.update({
                    where: { id: sessionId },
                    data: {
                        status: "APPROVED",
                        userId: user.id,
                    },
                });

                return res.send(`
          <h2>Login successful!</h2>
          <p>You can now return to your computer. ✅</p>
        `);
            } catch (dbErr) {
                console.error("DB error:", dbErr);
                return res.status(500).send("Failed to approve login.");
            }
        }
    )(req, res, next);
});

router.get("/failure", (_req, res) => {
    res.status(401).send(`
    <h2>Authentication failed</h2>
    <p>Please retry scanning the QR code.</p>
  `);
});

// --- QR session status (polled by desktop) ---

router.get("/qr/status/:id", async (req, res) => {
    try {
        const session = await prisma.qRSession.findUnique({
            where: { id: req.params.id },
            include: { user: true },
        });

        if (!session) {
            return res.status(404).json({ status: "INVALID" });
        }

        if (session.expiresAt < new Date()) {
            return res.json({ status: "EXPIRED" });
        }

        if (session.status !== "APPROVED") {
            return res.json({ status: session.status });
        }

        const accessToken = createAccessToken(session.userId!);
        const refreshToken = createRefreshToken(session.userId!);

        await prisma.refreshToken.create({
            data: {
                tokenHash: hashToken(refreshToken),
                userId: session.userId!,
            },
        });

        res.json({
            status: "APPROVED",
            accessToken,
            user: {
                name: session.user?.name,
                email: session.user?.email,
            },
        });
    } catch (err) {
        console.error("Status poll error:", err);
        res.status(500).json({ status: "ERROR" });
    }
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
router.post("/logout", async (req, res) => {
    console.log("logout hit")
    try {
        const auth = req.headers.authorization;
        if (!auth) return res.sendStatus(401);

        const token = auth.split(" ")[1];
        await prisma.refreshToken.updateMany({
            where: { tokenHash: hashToken(token) },
            data: { revoked: true },
        });

        res.json({ success: true });
    } catch {
        res.status(500).json({ error: "Logout failed" });
    }
});



export default router;
