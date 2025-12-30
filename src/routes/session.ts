// src/routes/session.ts
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { emitToUser, SessionEvents } from "../lib/websocket.js";

const router = Router();

/**
 * Get all sessions for the authenticated user
 */
router.get("/", requireAuth, async (req: Request, res: Response) => {
    try {
        const sessions = await prisma.session.findMany({
            where: {
                userId: req.userId!,
                isActive: true,
            },
            orderBy: {
                lastActivityAt: "desc",
            },
            select: {
                id: true,
                deviceName: true,
                deviceFingerprint: true,
                ipAddress: true,
                userAgent: true,
                createdAt: true,
                lastActivityAt: true,
            },
        });

        // Mark current session
        const sessionsWithCurrent = sessions.map((session) => ({
            ...session,
            isCurrent: session.id === req.sessionId,
        }));

        res.json({ sessions: sessionsWithCurrent });
    } catch (error) {
        console.error("Error fetching sessions:", error);
        res.status(500).json({ error: "Failed to fetch sessions" });
    }
});

/**
 * Revoke a specific session
 */
router.delete("/:id", requireAuth, async (req: Request, res: Response) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId!;

        // Verify the session belongs to the user
        const session = await prisma.session.findUnique({
            where: { id: sessionId },
        });

        if (!session || session.userId !== userId) {
            return res.status(404).json({ error: "Session not found" });
        }

        // Revoke the session
        await prisma.session.update({
            where: { id: sessionId },
            data: {
                isActive: false,
                revokedAt: new Date(),
            },
        });

        // Revoke associated refresh tokens
        await prisma.refreshToken.updateMany({
            where: { sessionId },
            data: { revoked: true },
        });

        // Notify via WebSocket
        emitToUser(userId, SessionEvents.SESSION_REVOKED, {
            sessionId,
            revokedBy: req.sessionId,
        });

        res.json({ success: true });
    } catch (error) {
        console.error("Error revoking session:", error);
        res.status(500).json({ error: "Failed to revoke session" });
    }
});

/**
 * Revoke all sessions except the current one
 */
router.delete("/others/revoke", requireAuth, async (req: Request, res: Response) => {
    try {
        const userId = req.userId!;
        const currentSessionId = req.sessionId!;

        // Revoke all other sessions
        const result = await prisma.session.updateMany({
            where: {
                userId,
                id: { not: currentSessionId },
                isActive: true,
            },
            data: {
                isActive: false,
                revokedAt: new Date(),
            },
        });

        // Revoke associated refresh tokens
        await prisma.refreshToken.updateMany({
            where: {
                userId,
                sessionId: { not: currentSessionId },
            },
            data: { revoked: true },
        });

        // Notify via WebSocket
        emitToUser(userId, SessionEvents.SESSION_REVOKED, {
            sessionId: "all_others",
            revokedBy: currentSessionId,
            count: result.count,
        });

        res.json({ success: true, revokedCount: result.count });
    } catch (error) {
        console.error("Error revoking other sessions:", error);
        res.status(500).json({ error: "Failed to revoke sessions" });
    }
});

/**
 * Revoke all sessions (force re-login)
 */
router.delete("/all/revoke", requireAuth, async (req: Request, res: Response) => {
    try {
        const userId = req.userId!;

        // Revoke all sessions
        const result = await prisma.session.updateMany({
            where: {
                userId,
                isActive: true,
            },
            data: {
                isActive: false,
                revokedAt: new Date(),
            },
        });

        // Revoke all refresh tokens
        await prisma.refreshToken.updateMany({
            where: { userId },
            data: { revoked: true },
        });

        // Notify via WebSocket
        emitToUser(userId, SessionEvents.SESSION_REVOKED, {
            sessionId: "all",
            revokedBy: req.sessionId,
            count: result.count,
        });

        res.json({ success: true, revokedCount: result.count });
    } catch (error) {
        console.error("Error revoking all sessions:", error);
        res.status(500).json({ error: "Failed to revoke all sessions" });
    }
});

export default router;
