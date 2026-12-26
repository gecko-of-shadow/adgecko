# Allow a site

[← Adgecko for Chrome](../README.md)

If a button is missing or a form won’t load, try **Fix this site** first. You can also [let a site show ads](#allow-a-website) or [get help with a blocked page](#a-page-chrome-says-is-blocked).

To open Adgecko, click the gecko in Chrome’s toolbar or choose **Extensions → Adgecko**.

## Fix this site first

On most sites, this keeps the ad and bad-site lists active and stops hiding ad boxes. **It also turns off Adgecko’s checks for unwanted pop-ups and commands copied to your clipboard.** Only try this on a site you trust.

1. Open Adgecko on the broken page. Under **Something broke?**, click **Fix this site**.
2. Save any unfinished work, click **Reload page** and try the broken button or form again.
3. Reopen Adgecko. Under **Did that fix it?**, choose **Yes** to keep the fix or **No** to restore your settings.

If you don’t answer, the question disappears after 24 hours. **The fix stays in place** until you click **Undo fix**.

<details>
<summary>Just need a pop-up?</summary>

The menu shows the website that a blocked window wanted to open. Check its name, then choose:

- **Open it** opens it once.
- **Always allow** lets this site open windows to that website from now on. **Undo** takes it back, and so does **Block again** in the settings. A website on the malware list has no buttons.
- **Allow all pop-ups here** turns off Adgecko’s pop-up guard on the whole site. Choose **Block pop-ups again** when you’re done.

</details>

## Then test without ad blocking

After **No**, click **Test without ad blocking** if offered. This temporarily [allows the site](#what-allowing-changes). Click **Reload page**, try again and reopen Adgecko.

- **Yes** keeps the site allowed: ads stay unblocked there.
- **No** restores blocking. Click **Reload page**.
- If you don’t answer, blocking resumes at the first check after 24 hours. Adgecko checks when Chrome starts, when you open Adgecko and every three hours.

You won’t see this test on YouTube, Twitch or Kick, or when the lists are already off.

<details>
<summary>Still broken? Test without Adgecko</summary>

An embedded sign-in box from another site keeps its own filters. Some Adgecko code also runs on allowed pages.

Enter `chrome://extensions` in Chrome’s address bar. Turn off **Adgecko**, reload the page and try again. Turn Adgecko back on and reload once more.

</details>

## Allow a website

On the site, open Adgecko and click **Allow this site**. The button changes to **Block again**. Click **Reload page** so blocked content can load.

## What allowing changes

- On most sites, **Allowed – not blocking here** means Adgecko stops filtering ads, trackers and pop-ups. It also stops hiding ad boxes and “turn off your ad blocker” messages.
- Malware blocking and the clipboard guard keep their current settings. An earlier fix can leave the clipboard guard off.
- The exception covers every page on the site and all its subdomains. For example, allowing `shop.example.com` includes `pay.shop.example.com` and leaves `www.example.com` alone.

<details>
<summary>What changes on YouTube, Twitch and Kick?</summary>

- On **YouTube and Twitch**, Adgecko’s built-in ad blocking keeps running. **Fix this site** pauses extra ad hiding. **Allow this site** also stops Adgecko from reloading a YouTube video that won’t start.
- On **Kick**, there is no **Fix this site**. **Allow this site** stops in-stream ad skipping.

</details>

## Undo it

Click the gecko on the same site. Choose **Block again** for an allowed site or **Undo fix** for a saved fix. If you used both, choose **Block again** first. Then click **Reload page**.

To review saved fixes and allowed sites, click the **Settings** gear and look under **Your sites**. Each site has its own button there, and **Undo** if you change your mind. You may need to set these choices again if you reinstall Adgecko or load a copy from another folder.

## A page Chrome says is blocked

If Chrome says **“This page has been blocked by an extension”**, Adgecko can’t read the site address. The usual **Allow this site** button won’t work.

> [!WARNING]
> **Never block** bypasses Adgecko’s bad-site and ad lists for the domain and all its subdomains, even when other sites load content from them. If you’re unsure about the address, keep the block.

1. Click the gecko, then **Website blocked by mistake? Allow it**.
2. Enter the exact domain you trust, such as `shop.example.com`, or paste the address. Adgecko keeps only the domain. Click **Never block**.
3. Reload the blocked tab.

To undo, click **Remove** beside the domain in **Settings → Your sites**. Adgecko rejects shared names such as `co.uk` and `github.io`.

## If a button is missing

Adgecko shows only the buttons that can do something on the open page. The line under the site name says why:

- **Checking this page…** — Wait for the site name.
- **No website found** — Chrome’s own pages, including new tabs, can’t be allowed. If a website was open before you installed or reloaded Adgecko, reload it.
- **Adgecko is off** — Click **Turn on**.
- **Ad blocking is off** — Click **Turn ad blocking on**.
- **Only known bad sites are blocked here** or **Nothing is blocked here** — There are no ad filters to change here.

## For developers

[How the popup finds the page](how-it-works.md#how-the-popup-finds-the-page) · [Permissions and storage](permissions-and-privacy.md#permissions)
