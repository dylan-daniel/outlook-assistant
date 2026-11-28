import { getStatus, login, signOut } from "@outlook-assistant/outlook";
import type { AuthStatus } from "@outlook-assistant/shared";

import { AppError } from "../errors.js";

/** Outlook sign-in state, with at most one browser sign-in running at a time. */
export class AuthService {
    private inFlight: Promise<AuthStatus> | undefined;
    private lastError: string | undefined;

    /** @param sessionPath Where the captured session is stored. */
    constructor(private readonly sessionPath: string) {}

    async status(): Promise<AuthStatus> {
        if (this.inFlight !== undefined) {
            return { state: "signing_in" };
        }
        return this.readStatus();
    }

    /** Opens the sign-in browser; callers arriving while one is open wait for the same result. */
    signIn(): Promise<AuthStatus> {
        this.inFlight ??= this.performSignIn().finally(() => {
            this.inFlight = undefined;
        });
        return this.inFlight;
    }

    async signOut(): Promise<AuthStatus> {
        await signOut(this.sessionPath);
        this.lastError = undefined;
        return { state: "signed_out" };
    }

    /** The signed-in account's address; throws a 401 when nobody is signed in. */
    async requireSignedIn(): Promise<string> {
        const status = await getStatus(this.sessionPath);
        if (!status.signedIn || status.account === undefined) {
            throw new AppError("You are not signed in. Sign in to Outlook first.", 401);
        }
        return status.account.upn;
    }

    private async performSignIn(): Promise<AuthStatus> {
        try {
            await login({ sessionPath: this.sessionPath });
        } catch (error) {
            this.lastError = error instanceof Error ? error.message : "Sign-in failed.";
            throw error;
        }
        this.lastError = undefined;
        return this.readStatus();
    }

    private async readStatus(): Promise<AuthStatus> {
        const status = await getStatus(this.sessionPath);
        if (status.signedIn && status.account !== undefined) {
            return { state: "signed_in", account: status.account.upn };
        }
        if (this.lastError !== undefined) {
            return { state: "error", message: this.lastError };
        }
        return { state: "signed_out" };
    }
}
