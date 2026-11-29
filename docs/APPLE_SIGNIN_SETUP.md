# Apple sign-in setup (what Suku must do)

Apple sign-in needs a Service ID and a key that only Suku can create,
because they live in his own Apple Developer and Supabase accounts. No
key is invented here.

## What Apple needs first

Creating a Service ID and a Sign in with Apple key needs an Apple
Developer Program membership (paid, 99 US dollars a year). If you do
not have one yet, enrol first at developer.apple.com, then follow the
steps below.

## Steps

1. In the Apple Developer portal (developer.apple.com, Certificates,
   Identifiers and Profiles), create a Service ID:
   - Description: `GiinMeet`
   - Identifier: `com.giinmeet.web` (you choose this, it becomes the
     Client ID in Supabase in step 3).
   - Turn on Sign in with Apple, then configure it:
     - Primary App ID: the GiinMeet App ID. Create one first if there
       is none yet.
     - Domains: `giinmeet.nimdaukus.com`
     - Return URL: `https://umeptngfntryekzxifvq.supabase.co/auth/v1/callback`
2. In the same portal, create a Key (Keys, then the plus button):
   - Turn on Sign in with Apple and choose the same primary App ID.
   - Register the key, then download the `.p8` file at once (it is
     shown only once).
   - Note the Key ID shown on the key detail page, and the Team ID
     (shown in the portal header, and in Membership details).
3. In the Supabase dashboard for project `giinmeet`, go to
   Authentication, Providers, Apple, and turn it on:
   - Service ID (Client ID): the identifier from step 1.
   - Team ID: from step 2.
   - Key ID: from step 2.
   - Private key: the contents of the `.p8` file from step 2.
   - Save.
4. No code change and no environment variable is needed: the app signs
   in with Supabase OAuth provider `apple`, the same way Google and
   Microsoft already work. If Apple is not enabled yet, the Apple
   button in the sign-in page says so plainly instead of failing
   silently.

If Apple sign-in is not wanted yet, skip this whole step. Google,
Microsoft and email sign-in are unaffected.

## Two things to know

- Apple only shares the user's name on the first sign-in, so GiinMeet
  keeps the name from that first sign-in. Later sign-ins return the
  email only.
- The Apple button sits on the sign-in page next to the Google and
  Microsoft buttons, in the same style, and it follows the language
  switcher (English, French, Kinyarwanda) like the rest of the page.

## What to retest live

After the setup above and the site deploys, retest on a real phone
plus a real two-person meeting is not needed for sign-in alone. Just
tap Sign in with Apple on a real phone, approve with Face ID or Touch
ID, and confirm you land on the GiinMeet dashboard signed in. Then
sign out and sign in again with Apple, and confirm the same account
comes back.
