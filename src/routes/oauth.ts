//src/routes/oauth.ts
import express, { Request, Response } from 'express';
import prisma from '../lib/prisma.js';
import crypto from 'crypto';
import { createAccessToken, createRefreshToken, getRefreshTokenExpiry } from '../utils/jwt.js';
import { generateDeviceFingerprint, getDeviceName, getIpAddress } from '../utils/deviceFingerprint.js';
import { emitToUser, SessionEvents } from '../lib/websocket.js';

const router = express.Router();

router.post("/device/code", async (req: Request, res: Response) => {
    const deviceCode = crypto.randomUUID();
    const userCode = Math.random().toString(36).substring(2, 8).toUpperCase();

    const expiresIn = parseInt(process.env.DEVICE_CODE_EXPIRY || "600"); // 10 min default

    await prisma.deviceAuthorization.create({
        data: {
            deviceCode,
            userCode,
            expiresAt: new Date(Date.now() + expiresIn * 1000),
            pollingCount: 0,
        },
    });

    res.json({
        device_code: deviceCode,
        user_code: userCode,
        verification_uri: `${process.env.BASE_URL}/device`,
        expires_in: expiresIn,
        interval: 5,
    });
});

router.post("/token", async (req, res) => {
    const { device_code } = req.body;

    const record = await prisma.deviceAuthorization.findUnique({
        where: { deviceCode: device_code },
    });

    if (!record) {
        return res.status(400).json({ error: "invalid_device_code" });
    }

    if (record.expiresAt < new Date()) {
        await prisma.deviceAuthorization.update({
            where: { id: record.id },
            data: { status: "EXPIRED" },
        });
        return res.status(400).json({ error: "expired_token" });
    }

    // Rate limiting: Check polling interval
    if (record.lastPolledAt) {
        const timeSinceLastPoll = Date.now() - record.lastPolledAt.getTime();
        const minInterval = record.interval * 1000; // Convert to milliseconds

        if (timeSinceLastPoll < minInterval) {
            return res.status(400).json({
                error: "slow_down",
                message: `Please wait ${record.interval} seconds between requests`
            });
        }
    }

    // Update polling stats
    await prisma.deviceAuthorization.update({
        where: { id: record.id },
        data: {
            pollingCount: { increment: 1 },
            lastPolledAt: new Date(),
        },
    });

    if (record.status === "PENDING") {
        return res.status(428).json({ error: "authorization_pending" });
    }

    if (record.status !== "APPROVED") {
        return res.status(400).json({ error: "access_denied" });
    }

    // Create session with device info from request
    const deviceFingerprint = generateDeviceFingerprint(req);
    const deviceName = getDeviceName(req);
    const ipAddress = getIpAddress(req);

    // Check for single-device mode
    const singleDeviceMode = process.env.SINGLE_DEVICE_MODE === "true";
    if (singleDeviceMode) {
        await prisma.session.updateMany({
            where: { userId: record.userId!, isActive: true },
            data: { isActive: false, revokedAt: new Date() },
        });
    }

    const session = await prisma.session.create({
        data: {
            userId: record.userId!,
            userAgent: req.headers["user-agent"],
            ipAddress,
            deviceFingerprint,
            deviceName,
        },
    });

    // Create tokens
    const accessToken = createAccessToken(record.userId!, session.id);
    const refreshToken = createRefreshToken(record.userId!, session.id);

    // Store refresh token
    const tokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");
    await prisma.refreshToken.create({
        data: {
            tokenHash,
            userId: record.userId!,
            sessionId: session.id,
            expiresAt: getRefreshTokenExpiry(),
        },
    });

    // Notify via WebSocket
    emitToUser(record.userId!, SessionEvents.SESSION_CREATED, {
        sessionId: session.id,
        deviceName,
    });

    res.json({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: "Bearer",
        expires_in: 900,
    });
});


export default router;