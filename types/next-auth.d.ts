import NextAuth, { DefaultSession } from "next-auth"

declare module "next-auth" {
  interface Session {
    botPasswordSetupAvailable?: boolean
    mobileWebSessionId?: string
    accessTokenExpiresAt?: number
    accessToken?: string
    accessTokenRefreshError?: string
    userId?: string
    user: {
      id?: string
    } & DefaultSession["user"]
  }

  interface User {
    botPasswordSetup?: string
    botPasswordTicket?: string
    accessToken?: string
    refreshToken?: string
    accessTokenExpiresAt?: number
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    botPasswordSetup?: string
    botPasswordTicket?: string
    mobileWebSessionId?: string
    accessToken?: string
    refreshToken?: string
    accessTokenExpiresAt?: number
    refreshRetryAt?: number
    accessTokenRefreshError?: string
    userId?: string
  }
}
