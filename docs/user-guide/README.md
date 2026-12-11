# User guide

`admin-guide.pdf` is the printable owner and admin guide. `admin-guide.html` is its source, and `images/` holds its screenshots.

## Updating it

When the admin screens change, take the screenshots again, then rebuild the PDF. Both steps run locally and never touch the live site.

1. Start the local Supabase stack, then run this from `apps/web`:

   ```
   GUIDE_SHOTS=1 npm run e2e:local -- e2e/guide-admin.spec.ts
   ```

   The first run fills the local database with sample people and exams. Later runs reuse that data. To start the sample data again, reset the local database with `npx supabase db reset --local` and delete `stem-guide-world.json` from the system temp folder.

2. Edit `admin-guide.html` if the wording needs to change.

3. Run this from the repository root:

   ```
   node docs/user-guide/build-pdf.mjs
   ```

   It writes `admin-guide.pdf`, and it stops with an error if a picture the guide uses is missing.

## Left out on purpose

Paper allocation, Notices and the Audit log still show sample data ("Preview — sample data"), so the guide only mentions them. Add them once they are built.
