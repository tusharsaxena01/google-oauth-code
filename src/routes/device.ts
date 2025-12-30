import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";

const router = Router();

/**
 * Show device activation page
 */
router.get("/device", async (req, res) => {
    const userCode = (req.query.user_code as string)?.toUpperCase();

    if (!userCode) {
        // Show manual entry UI
        return res.send(`
      <h2>Activate Device</h2>
      <form method="POST" action="/device">
        <input
          name="userCode"
          placeholder="Enter code shown on device"
          required
        />
        <button type="submit">Continue</button>
      </form>
    `);
    }

    const record = await prisma.deviceAuthorization.findUnique({
        where: { userCode },
    });

    if (!record || record.expiresAt < new Date()) {
        return res.send("Invalid or expired code");
    }

    res.send(`
    <h2>Sign in</h2>
    <p>Code: <b>${userCode}</b></p>

    <a href="/auth/google?device_code=${record.deviceCode}">
      Continue with Google
    </a>
  `);
});

router.post("/device", async (req, res) => {
    const userCode = req.body.userCode?.toUpperCase();

    if (!userCode) {
        return res.status(400).send("Missing user code");
    }

    const record = await prisma.deviceAuthorization.findUnique({
        where: { userCode },
    });

    if (!record || record.expiresAt < new Date()) {
        return res.status(400).send("Invalid or expired code");
    }

    if (record.status !== "PENDING") {
        return res.status(400).send("Code already used");
    }

    res.redirect(`/auth/google?device_code=${record.deviceCode}`);
});



export default router;