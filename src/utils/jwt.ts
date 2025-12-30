// src/utils/jwt.ts
import jwt from "jsonwebtoken";

const ACCESS_TOKEN_EXPIRY = process.env.ACCESS_TOKEN_EXPIRY || "15m";
const REFRESH_TOKEN_EXPIRY = process.env.REFRESH_TOKEN_EXPIRY || "7d";

export const createAccessToken = (userId: string, sessionId?: string) => {
    // @ts-ignore - JWT types have issues with string expiresIn
    return jwt.sign(
        { userId, sessionId },
        process.env.JWT_SECRET!,
        { expiresIn: ACCESS_TOKEN_EXPIRY }
    );
};

export const createRefreshToken = (userId: string, sessionId: string) => {
    // @ts-ignore - JWT types have issues with string expiresIn
    return jwt.sign(
        { userId, sessionId },
        process.env.JWT_REFRESH_SECRET!,
        { expiresIn: REFRESH_TOKEN_EXPIRY }
    );
};

export interface AccessTokenPayload {
    userId: string;
    sessionId?: string;
}

export interface RefreshTokenPayload {
    userId: string;
    sessionId: string;
}

export const verifyAccessToken = (token: string): AccessTokenPayload => {
    return jwt.verify(token, process.env.JWT_SECRET!) as AccessTokenPayload;
};

export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET!) as RefreshTokenPayload;
};

/**
 * Calculate expiry date for refresh tokens
 */
export const getRefreshTokenExpiry = (): Date => {
    const expiry = REFRESH_TOKEN_EXPIRY;
    const match = expiry.match(/^(\d+)([dhms])$/);

    if (!match) {
        // Default to 7 days if invalid format
        return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    const value = parseInt(match[1]);
    const unit = match[2];

    const multipliers: Record<string, number> = {
        s: 1000,
        m: 60 * 1000,
        h: 60 * 60 * 1000,
        d: 24 * 60 * 60 * 1000,
    };

    const milliseconds = value * multipliers[unit];
    return new Date(Date.now() + milliseconds);
};
