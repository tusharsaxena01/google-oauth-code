//src/middleware/auth.ts
import { Request, Response, NextFunction } from "express";
import jwt from 'jsonwebtoken';
import prisma from "../lib/prisma.js";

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

        req.userId = payload.userId;
        req.sessionId = payload.sessionId;
        next();
    } catch {
        return res.status(401).json({ error: "Invalid token" });
    }
}
