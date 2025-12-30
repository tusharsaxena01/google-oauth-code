//src/routes/oauth.ts
import express, { Request, Response } from 'express';
import prisma from '../lib/prisma.js';
import crypto from 'crypto';
import { createAccessToken } from '../utils/jwt.js';

const router = express.Router();

router.post("/device/code", async (req: Request, res: Response) => {
    const deviceCode = crypto.randomUUID();
    const userCode = Math.random().toString(36).substring(2, 8).toUpperCase();

    const expiresIn = 10 * 60; // 10 min

    await prisma.deviceAuthorization.create({
        data: {
            deviceCode,
            userCode,
            expiresAt: new Date(Date.now() + expiresIn * 1000),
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
        return res.status(400).json({ error: "expired_token" });
    }

    if (record.status === "PENDING") {
        return res.status(428).json({ error: "authorization_pending" });
    }

    if (record.status !== "APPROVED") {
        return res.status(400).json({ error: "access_denied" });
    }

    const accessToken = createAccessToken(record.userId!, record!.id);

    res.json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: 900,
    });
});


export default router;