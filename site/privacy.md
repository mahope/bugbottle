This policy covers two different things: the website bugbottle.dev, and the
open source library that is documented on it. The short version is that the
site counts visits without cookies, and that the library never sends us
anything.

Last updated 22 December 2026. The Danish version is
[Privatlivspolitik](/da/privatlivspolitik/).

## Who is responsible

Mahope, CVR 39413892, Denmark, is the data controller for bugbottle.dev. Write
to [mads@mahoje.dk](mailto:mads@mahoje.dk) about anything on this page.

## The library sends us nothing

bugbottle is code that somebody else builds into their own website or
application. When a visitor there sends a bug report, it goes to an address the
owner of that site has chosen, normally a route on their own server. From there
the owner may pass it on to services they use themselves, such as mail or an
issue tracker. There is no bugbottle server in between, no account, no licence
check and no usage statistics. We cannot see the reports, and we do not know who
runs the library.

So the owner of the site is the data controller for those reports, and we are
not their data processor. If you sent a report through a site that uses
bugbottle and want a copy or a deletion, ask that site.

What a report can hold depends on what the owner has switched on. It is the
message, the page address, browser and window details and recent console errors,
and optionally contact details, an element, a screenshot, recent clicks, network
requests, performance figures and a replay. With the performance figures can come
a list of what the site keeps in the browser: the names of cookies and of keys in
local and session storage, and how long the stored values are. The value itself
is included only for storage keys the owner has listed, and never for a cookie.
The owner can also add fields of their own. The
[privacy checklist](/docs/privacy-checklist/) goes through it field by field and
has a paragraph site owners can use in their own policy.

The WordPress plugin works the same way: reports are stored in the WordPress
site's own database. Screenshots, if the owner has turned them on, are stored
beside it as files in the site's uploads folder, under
`wp-content/uploads/bugbottle/`. A request for a copy or a deletion therefore
covers both places. The plugin closes that folder to visitors with an `.htaccess`
file, which only works on Apache; on nginx the owner has to add
[a rule](/docs/wordpress/) themselves.

A site that loads the library from a public CDN such as
jsDelivr makes its visitors' browsers contact that CDN. A site that wants to
avoid that can host the file itself.

## What this website processes

**Visit statistics.** We count visits with Umami, which we host ourselves on a
server in the EU (Hetzner, Finland). For each page view it receives the page
address, the page title, the site you came from, your browser, operating system,
screen size and language, and the country or area your IP address points to. The
IP address is used to work that out and to tell visits apart, and is not stored
with the statistics. From the page address we keep the path and the campaign tags
(`utm_…` and `ref`); everything else in the query string is removed in your
browser before anything is sent. We also count clicks on links that lead to other
sites, including GitHub, npm and the donation page, and on file downloads.

**Campaign tags.** If you arrive through a link with `utm_` tags, for example
from a newsletter, those tags are kept in your browser's session storage until
you close the tab. They tell us which link led to a click on GitHub, npm or the
donation page. If there are no such tags, nothing is stored.

**Delivery and server logs.** The site is delivered through Cloudflare, which
processes your IP address and technical request details to deliver the page and
protect it against attacks. The web server writes ordinary access logs with the
IP address, the time, the page requested and the browser.

**The demo.** The bug report you can fill in on the front page stays in your
browser. It is shown to you and sent nowhere.

There are no cookies from us, no advertising and no profiles.

## If you donate

Donations are paid through Stripe, on Stripe's own page. The link carries the
name of the page you came from and any campaign tags. Stripe handles the payment
and is responsible for its own processing under
[Stripe's privacy policy](https://stripe.com/privacy). We never see your full card
number. We can see what Stripe shows the recipient of a payment: the amount, the
date, and the name, email address and billing details you entered. We use it for
our accounts.

## If you write to us

If you send a mail, we use your address and what you write to answer you. Issues
and pull requests on GitHub are public and are covered by
[GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Legal basis and how long we keep it

| What | Legal basis (GDPR) | How long |
|---|---|---|
| Visit statistics and campaign tags | Legitimate interest in knowing what is read and which links work, article 6(1)(f) | Statistics as long as they are useful for comparing periods; campaign tags until you close the tab |
| Delivery and server logs | Legitimate interest in running and protecting the site, article 6(1)(f) | Only as long as they are needed for operation, troubleshooting and security |
| Donations | Legal obligation to keep accounts, article 6(1)(c) | Five years from the end of the financial year, as Danish bookkeeping law requires |
| Mail | Legitimate interest in answering you, article 6(1)(f) | Until the matter is closed and there is no longer a reason to keep it |

## Who else is involved

Hetzner hosts the statistics server, Cloudflare delivers the site and Stripe
handles donations. Cloudflare and Stripe may process data outside the EU, and
rely on the EU-US Data Privacy Framework or the European Commission's standard
contractual clauses when they do. We do not sell data or pass it on for
marketing.

## Your rights

You can ask to see the data we hold about you, have it corrected or deleted, have
the processing restricted, and object to processing based on legitimate
interest. Write to [mads@mahoje.dk](mailto:mads@mahoje.dk). The visit statistics
hold no name or address, so we normally cannot find an individual visitor in
them.

You can complain to the Danish Data Protection Agency,
[Datatilsynet](https://www.datatilsynet.dk/english), or to the authority in the
EU country where you live.

## Changes

If the site starts doing something new with data, this page changes at the same
time, and so does the date at the top. Every earlier version is in the
[public repository](https://github.com/mahope/bugbottle/commits/main/site/privacy.md).
