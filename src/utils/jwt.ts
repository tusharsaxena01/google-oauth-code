// src/utils/jwt.ts
import jwt from "jsonwebtoken";

export const createAccessToken = (userId: string, sessionId?: string) =>
    jwt.sign(
        { userId, sessionId },
        process.env.JWT_SECRET!,
        { expiresIn: "15m" }
    );

export const createRefreshToken = (userId: string) =>
    jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET!, { expiresIn: "7d" });
