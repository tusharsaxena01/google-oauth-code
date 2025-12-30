//src/middleware/auth.ts
import { Request, Response, NextFunction } from "express";
import jwt from 'jsonwebtoken';
import prisma from "../lib/prisma.js";
import { generateDeviceFingerprint } from "../utils/deviceFingerprint.js";

export async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction
) {
    try {
        const auth = req.headers.authorization;
        if (!auth) return res.sendStatus(401);

        const token = auth.split(" ")[1];
        const payload = jwt.verify(token, process.env.JWT_SECRET!) as any;

        const session = await prisma.session.findUnique({
            where: { id: payload.sessionId },
        });

        if (!session || !session.isActive) {
            return res.status(401).json({
                error: "Session expired. Logged in elsewhere.",
            });
        }

        // Update session activity
        await prisma.session.update({
            where: { id: payload.sessionId },
            data: { lastActivityAt: new Date() },
        });

        // Optional: Strict device fingerprint validation
        const strictMode = process.env.STRICT_DEVICE_VALIDATION === "true";
        if (strictMode && session.deviceFingerprint) {
            const currentFingerprint = generateDeviceFingerprint(req);
            if (currentFingerprint !== session.deviceFingerprint) {
                return res.status(401).json({
                    error: "Device mismatch detected",
                });
            }
        }

        req.userId = payload.userId;
        req.sessionId = payload.sessionId;
        next();
    } catch {
        return res.status(401).json({ error: "Invalid token" });
    }
}
