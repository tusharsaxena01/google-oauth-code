// src/app.ts
import express from "express";
import session from "express-session";
import passport from "./lib/passport.js";
import authRouter from "./routes/auth.js";

const app = express();

app.use(express.json());
app.use(
    session({
        secret: process.env.SESSION_SECRET || "keyboard-cat",
        resave: false,
        saveUninitialized: false,
        cookie: {
            secure: false, // true if using HTTPS
            httpOnly: true,
            maxAge: 1000 * 60 * 5, // 5 minutes
        },
    })
);

app.use(passport.initialize());
app.use(passport.session());

app.use(express.static("public"));
app.use("/auth", authRouter);

export default app;
