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
router.get(
    "/google/callback",
    passport.authenticate("google", { failureRedirect: "/auth/failure" }),
    async (req: Request, res: Response) => {
        const user = req.user as any;
        const sessionId = req.query.state as string; // <-- get sessionId from state

        console.log("sessionId from state:", sessionId);

        if (sessionId) {
            const qrSession = await prisma.qRSession.update({
                where: { id: sessionId },
                data: { status: "APPROVED", userId: user.id },
            });
        }

        res.send(`
      <h2>Login successful!</h2>
      <p>You can now go back to your computer. ✅</p>
    `);
    }
);

router.get("/failure", (req: Request, res: Response) => {
    res.send("Failed to authenticate.");
});


// --- QR session status (polled by desktop) ---
router.get("/qr/status/:id", async (req: Request, res: Response) => {
    const session = await prisma.qRSession.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });

    if (!session) return res.sendStatus(404);

    if (session.status === "APPROVED" && session.user) {
        const accessToken = createAccessToken(session.userId!);
        const refreshToken = createRefreshToken(session.userId!);

        await prisma.refreshToken.create({
            data: { token: refreshToken, userId: session.userId! },
        });

        return res.json({
            status: "APPROVED",
            accessToken,
            refreshToken,
            user: {
                name: session.user.name,
                email: session.user.email,
            },
        });
    }

    res.json({ status: session.status });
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
router.post("/logout", async (req: Request, res: Response) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader) return res.sendStatus(401);

        const token = authHeader.split(" ")[1];
        await prisma.refreshToken.updateMany({
            where: { token },
            data: { revoked: true },
        });

        res.json({ success: true });
    } catch (err) {
        res.sendStatus(500);
    }
});


export default router;
