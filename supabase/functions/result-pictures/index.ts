// Signed links to the pictures of a family's annotated script, for the results page. The logic is in handler.ts so it
// can be tested without a server.
import { callerClient, requireCaller, serviceClient } from "../_shared/auth.ts";
import { handle } from "../_shared/errors.ts";
import { makeHandler } from "./handler.ts";

Deno.serve(handle(makeHandler({ requireCaller, callerClient, serviceClient })));
