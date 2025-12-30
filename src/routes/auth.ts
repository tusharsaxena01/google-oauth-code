// src/routes/auth.ts
import { v4 as uuid } from "uuid";
import QRCode from "qrcode";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import jwt from "jsonwebtoken";
import passport from "../lib/passport.js";
import crypto from "crypto";
const router = Router();
import { createAccessToken, createRefreshToken } from "../utils/jwt.js";
import { requireAuth } from "../middleware/auth.js";

function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

router.get("/success", (_req: Request, res: Response) => {
    res.send(`
    <h2>Login successful!</h2>
    <p>You can now return to your computer to complete QR login.</p>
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
    const session = await prisma.qRSession.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });

    if (!session) return res.json({ status: "EXPIRED" });
    if (session.status !== "APPROVED") return res.json({ status: session.status });

    const accessToken = createAccessToken(session.userId!);

    res.json({
        status: "APPROVED",
        accessToken,
        user: {
            id: session.user!.id,
            name: session.user!.name,
            email: session.user!.email,
            provider: session.user!.provider,
        },
    });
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

router.get(
    "/google/callback",
    passport.authenticate("google", { failureRedirect: "/auth/failure" }),
    async (req, res) => {
        const state = req.query.state as string;
        if (!state) return res.send("Missing state");

        // --- QR FLOW ---
        if (state.startsWith("qr:")) {
            const qrSessionId = state.replace("qr:", "");

            await prisma.qRSession.update({
                where: { id: qrSessionId },
                data: {
                    status: "APPROVED",
                    userId: req.user.id,
                },
            });

            return res.redirect("/auth/success");
        }

        // --- DEVICE FLOW ---
        if (state.startsWith("device:")) {
            const deviceCode = state.replace("device:", "");

            await prisma.deviceAuthorization.update({
                where: { deviceCode },
                data: {
                    userId: req.user.id,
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
    res.status(401).send(`
    <h2>Authentication failed</h2>
    <p>Please retry scanning the QR code.</p>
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