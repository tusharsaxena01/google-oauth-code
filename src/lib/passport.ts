// src/lib/passport.ts
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import prisma from "./prisma.js";

passport.use(
    new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            callbackURL: `${process.env.BASE_URL}/auth/google/callback`,
        },
        async (_accessToken, _refreshToken, profile, done) => {
            try {
                // Find or create user
                let user = await prisma.user.findUnique({
                    where: {
                        provider_providerId: {  // composite unique constraint
                            provider: "google",
                            providerId: profile.id,
                        },
                    },
                });
                if (!user) {
                    user = await prisma.user.create({
                        data: {
                            name: profile.displayName || "Unknown",
                            email: profile.emails?.[0]?.value || "",
                            provider: 'google',
                            providerId: profile.id
                        },
                    });
                }
                done(null, user);
            } catch (err) {
                done(err as any, null);
            }
        }
    )
);

passport.serializeUser((user: any, done) => done(null, user.id));
passport.deserializeUser(async (id: string, done) => {
    const user = await prisma.user.findUnique({ where: { id } });
    done(null, user);
});

export default passport;
