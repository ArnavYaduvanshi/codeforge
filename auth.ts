import NextAuth from "next-auth";

import authConfig from "./auth.config";
import { db } from "./lib/db";
import { getUserById } from "@/features/auth/actions";

const ROLE_REFRESH_MS = 5 * 60 * 1000;

export const { auth, handlers, signIn, signOut } = NextAuth({
  callbacks: {
    async signIn({ user, account }) {
      if (!user.email) return false;

      let existingUser = await db.user.findUnique({
        where: { email: user.email },
      });

      if (!existingUser) {
        existingUser = await db.user.create({
          data: {
            email: user.email,
            name: user.name,
            image: user.image,
          },
        });
      }

      if (account) {
        const existingAccount = await db.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
        });

        if (!existingAccount) {
          await db.account.create({
            data: {
              userId: existingUser.id,
              provider: account.provider,
              providerAccountId: account.providerAccountId,
              type: account.type,
            },
          });
        }
      }

      return true;
    },

    // Runs on every session read. Hit the database only at sign-in and then at
    // most every ROLE_REFRESH_MS, so a role change still reaches the token.
    async jwt({ token, user }) {
      if (user?.email) {
        const dbUser = await db.user.findUnique({ where: { email: user.email } });
        if (dbUser) {
          token.sub = dbUser.id;
          token.name = dbUser.name;
          token.email = dbUser.email;
          token.picture = dbUser.image;
          token.role = dbUser.role;
          token.roleCheckedAt = Date.now();
        }
        return token;
      }

      if (!token.sub) return token;
      if (token.roleCheckedAt && Date.now() - token.roleCheckedAt < ROLE_REFRESH_MS) return token;

      const existingUser = await getUserById(token.sub);
      if (existingUser) {
        token.name = existingUser.name;
        token.email = existingUser.email;
        token.role = existingUser.role;
      }
      token.roleCheckedAt = Date.now();
      return token;
    },

    async session({ session, token }) {
      if (token.sub && session.user) {
        session.user.id = token.sub;
      }
      if (session.user) {
        session.user.role = token.role;
      }
      return session;
    },
  },

  secret: process.env.AUTH_SECRET,

  session: {
    strategy: "jwt",
  },

  ...authConfig,
});