// src/utils/scheduler.ts
import prisma from "../lib/prisma.js";

/**
 * Background job scheduler for cleanup tasks
 * Runs every 5 minutes to clean up expired records
 */
export function startScheduler() {
    const INTERVAL = 5 * 60 * 1000; // 5 minutes

    console.log("🕐 Starting background scheduler...");

    // Run immediately on startup
    runCleanupJobs();

    // Then run every 5 minutes
    setInterval(() => {
        runCleanupJobs();
    }, INTERVAL);
}

async function runCleanupJobs() {
    try {
        await cleanupExpiredQRSessions();
        await cleanupExpiredDeviceAuthorizations();
        await cleanupExpiredRefreshTokens();
        await cleanupInactiveSessions();
    } catch (error) {
        console.error("❌ Error running cleanup jobs:", error);
    }
}

/**
 * Delete expired QR sessions
 */
async function cleanupExpiredQRSessions() {
    const result = await prisma.qRSession.deleteMany({
        where: {
            expiresAt: {
                lt: new Date(),
            },
        },
    });

    if (result.count > 0) {
        console.log(`🧹 Cleaned up ${result.count} expired QR sessions`);
    }
}

/**
 * Update status and delete old expired device authorizations
 */
async function cleanupExpiredDeviceAuthorizations() {
    // First, update status to EXPIRED
    const updated = await prisma.deviceAuthorization.updateMany({
        where: {
            expiresAt: {
                lt: new Date(),
            },
            status: {
                not: "EXPIRED",
            },
        },
        data: {
            status: "EXPIRED",
        },
    });

    if (updated.count > 0) {
        console.log(`⏰ Marked ${updated.count} device authorizations as expired`);
    }

    // Delete expired records older than 1 hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const deleted = await prisma.deviceAuthorization.deleteMany({
        where: {
            status: "EXPIRED",
            expiresAt: {
                lt: oneHourAgo,
            },
        },
    });

    if (deleted.count > 0) {
        console.log(`🧹 Cleaned up ${deleted.count} old expired device authorizations`);
    }
}

/**
 * Delete expired and revoked refresh tokens
 */
async function cleanupExpiredRefreshTokens() {
    const result = await prisma.refreshToken.deleteMany({
        where: {
            OR: [
                {
                    expiresAt: {
                        lt: new Date(),
                    },
                },
                {
                    revoked: true,
                    createdAt: {
                        lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // 7 days old
                    },
                },
            ],
        },
    });

    if (result.count > 0) {
        console.log(`🧹 Cleaned up ${result.count} expired/revoked refresh tokens`);
    }
}

/**
 * Clean up old inactive sessions (revoked more than 30 days ago)
 */
async function cleanupInactiveSessions() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const result = await prisma.session.deleteMany({
        where: {
            isActive: false,
            revokedAt: {
                lt: thirtyDaysAgo,
            },
        },
    });

    if (result.count > 0) {
        console.log(`🧹 Cleaned up ${result.count} old inactive sessions`);
    }
}
