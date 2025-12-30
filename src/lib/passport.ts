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
            passReqToCallback: true,
        },
        async (_req, _accessToken, _refreshToken, profile, done) => {
            try {
                let user = await prisma.user.findUnique({
                    where: {
                        provider_providerId: {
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
                            provider: "google",
                            providerId: profile.id,
                        },
                    });
                }

                return done(null, user);
            } catch (err) {
                return done(err as any, false);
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
