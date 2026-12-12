import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { DATA_DEPENDENCIES } from '../data-dependencies';
import { dependencyQuestion } from '../dependencies';

const scenarios = [
  {
    id: 'inventory-feed',
    want: 'Display real-time inventory for each warehouse.',
    limit: 'Our only source is a weekly stock export.',
    compatible: 'Show stock as of the last import.',
    answer: 'We can connect a live inventory feed.',
  },
  {
    id: 'draft-transfer',
    want: 'Let users resume their draft on another device.',
    limit: 'Drafts must remain on the original device only.',
    compatible: 'Let users resume the form in the same browser.',
    answer: 'An encrypted draft export is allowed.',
  },
  {
    id: 'repeat-customers',
    want: 'Report the repeat customer rate by quarter.',
    limit: 'Only aggregate sales totals are available.',
    compatible: 'Compare total sales year over year.',
    answer: 'We can supply anonymised purchase histories.',
  },
  {
    id: 'automatic-debits',
    want: 'Charge members automatically each week.',
    limit: 'Every payment requires manual approval by the payer.',
    compatible: 'Send a weekly payment reminder automatically.',
    answer: 'Customers can set up a recurring mandate.',
  },
  {
    id: 'offline-booking',
    want: 'Prevent double bookings across our ticket desks.',
    limit: 'The ticket desks cannot communicate with each other.',
    compatible: 'Let each desk print tickets.',
    answer: 'Assign separate seat blocks to each desk.',
  },
  {
    id: 'suppression-list',
    want: 'Remember all unsubscribes for future campaigns.',
    limit: 'Delete all subscriber records after each campaign.',
    compatible: 'Put an unsubscribe link in each campaign.',
    answer: 'Keep a hashed suppression list.',
  },
  {
    id: 'nearest-branch',
    want: 'Automatically select the closest store to each customer.',
    limit: 'We cannot collect location data.',
    compatible: 'List every store in postcode order.',
    answer: 'Visitors can enter their postcode.',
  },
  {
    id: 'payment-reference',
    want: 'Can the system automatically match each transfer to the correct invoice?',
    limit: 'Our bank provides only the amount and date. Several tenants send identical amounts on the same day.',
    compatible: 'Show a daily total of payments.',
    answer: 'Include a unique payment reference.',
  },
  {
    id: 'attendance-proof',
    want: 'Issue certificates only to people who attended.',
    limit: 'We have a signup list but no attendance records.',
    compatible: 'Give all registrants a participation pack.',
    answer: 'Scan attendance QR codes at the door.',
  },
  {
    id: 'remote-alerts',
    want: 'Send an instant SMS alert to our head office.',
    limit: 'The station has no outside communication.',
    compatible: 'Sound a local alarm at the station.',
    answer: 'Install a satellite link.',
  },
  {
    id: 'private-indexing',
    want: 'Google must index the full text of our reports.',
    limit: 'Every report requires a member login.',
    compatible: 'Index the report titles in our internal search.',
    answer: 'Publish full public copies.',
  },
  {
    id: 'write-access',
    want: 'Automatically update order status in our ERP.',
    limit: 'The ERP API is read-only.',
    compatible: 'Read order status from the ERP.',
    answer: 'We can use a separate write API.',
  },
  {
    id: 'unique-vote',
    want: 'Enforce one vote per person.',
    limit: 'There is no way to identify voters.',
    compatible: 'Allow unlimited votes.',
    answer: 'Issue single-use voting tokens.',
  },
  {
    id: 'offline-stream',
    want: 'Stream training videos from our website.',
    limit: 'The venue has no internet connection.',
    compatible: 'Play local videos at the venue.',
    answer: 'Preload the videos before arrival.',
  },
  {
    id: 'publish-permission',
    want: 'Please publish the landing pages yourself.',
    limit: 'Only the site administrator can publish content.',
    compatible: 'Prepare the pages for our administrator to publish.',
    answer: 'We will grant you publishing access.',
  },
  {
    id: 'live-service',
    want: 'Fetch the latest queue length from the cloud dashboard every five minutes.',
    limit: 'The display must remain disconnected from the network.',
    compatible: 'Play the information slides stored on this device.',
    answer: 'Allow a network connection to the dashboard.',
  },
  {
    id: 'ad-rights',
    want: 'Use this song in a sponsored video.',
    limit: 'The song is licensed for personal use only.',
    compatible: 'Play the song at home.',
    answer: 'We have advertising rights for the song.',
  },
  {
    id: 'local-edits',
    want: 'Automatically sync profile changes between my devices.',
    limit: 'Changes must never leave the original browser.',
    compatible: 'Keep changes when I reload the same tab.',
    answer: 'Encrypted sync is allowed.',
  },
  {
    id: 'visitor-contact',
    want: 'Text a follow-up to each shopper who left an item in their cart.',
    limit: 'We have only anonymous visit totals.',
    compatible: 'Count unfinished baskets by day.',
    answer: 'We also have an opt-in contact list for those shoppers.',
  },
];

describe.each(scenarios)('$id', ({ id, want, limit, compatible, answer }) => {
  const gaps = (text: string) => analyze(text).findings.filter(f => !f.dismissed && f.dependency === id);

  it('quotes both sides and asks one grounded question', () => {
    const text = limit + ' ' + want;
    const review = analyze(text);
    const findings = review.findings.filter(f => !f.dismissed && f.dependency === id);
    expect(findings).toHaveLength(1);
    const gap = findings[0]!;
    expect(gap.kind).toBe('tension');
    expect(gap.label).toBe('unclear');
    expect(gap.spans).toHaveLength(2);
    const quotes = gap.spans.map(s => s.text);
    expect(want).toContain(quotes[0]);
    expect(limit).toContain(quotes[1]);
    const question = dependencyQuestion(gap, quotes);
    for (const quote of quotes) expect(question).toContain(quote);
    expect(question).toMatch(/\?$/);
    expect(verifyGrounding(text, review.findings, review.brief).ok).toBe(true);
  });

  it('does not object to a compatible feature or a supplied alternative', () => {
    expect(gaps(limit + ' ' + compatible)).toEqual([]);
    expect(gaps(want + ' ' + limit + ' ' + answer)).toEqual([]);
    expect(gaps(want)).toEqual([]);
  });
});

it('has positive and negative controls for each new dependency', () => {
  expect(scenarios.map(row => row.id).sort()).toEqual(DATA_DEPENDENCIES.map(rule => rule.id).sort());
});

it.each([
  ['ad-rights', 'Use our image in a paid ad. The licence is for personal use only.'],
  ['ad-rights', 'Use our song in a paid ad. Our licence only covers internal use.'],
  ['visitor-contact', 'Message everyone who visited our online store. Our only records are anonymous traffic totals.'],
  ['repeat-customers', 'Show how many buyers placed orders at least twice. We cannot link orders to individual buyers.'],
  ['repeat-customers', 'Count shoppers who purchased more than once. Nothing connects receipts to customers.'],
  ['publish-permission', 'Put the revised listings live on our site yourself. Only an owner may publish listings.'],
  ['live-service', 'Refresh the current timetable from the online schedule every hour. The screen is isolated from all networks.'],
  ['ad-rights', 'Put this track in our paid video campaign. We only have permission to play it on the premises.'],
  ['ad-rights', 'Use the photo in a commercial advertisement. The licence explicitly excludes advertising.'],
  ['local-edits', 'When I edit a record on my laptop, it must show up automatically when I log in on my tablet. All edits must stay exclusively in the browser that created them.'],
  ['visitor-contact', 'Email a coupon to every visitor who abandoned a basket. The only data available is an anonymous weekly count.'],
  ['draft-transfer', 'Drafts must remain on the original device only. No encrypted draft export allowed. Let users resume the form on another device.'],
  ['inventory-feed', 'Recalculate stock instantly after checkout. Sirf subah ko inventory report aati hai.'],
  ['draft-transfer', 'People can begin on a desktop then finish the application on a tablet. Form data must never leave the device.'],
  ['repeat-customers', 'Show how many customers returned this year. We have no customer records.'],
  ['automatic-debits', 'Automatically debit fees for each term. Our policy is manual transfers only and the parent approves every payment.'],
  ['offline-booking', 'Ensure each room cannot be booked twice. All branches work offline.'],
  ['suppression-list', 'Customers who unsubscribe must never get promotional emails. Purge every recipient address after sending.'],
  ['nearest-branch', 'Pick the shop closest to me. No geolocation.'],
  ['payment-reference', 'Automatically link payments to orders. The file includes just date and amount. People send the same fee on the same date.'],
  ['attendance-proof', 'Send certificates only to attendees. Nobody records attendance.'],
  ['remote-alerts', 'We need real-time push notifications. No mobile coverage or internet.'],
  ['private-indexing', 'Make entire posts searchable on Bing. We publish members-only posts.'],
  ['write-access', 'Automatically sync customer status to the CRM. No write permissions.'],
  ['unique-vote', 'Limit ballots to one vote per member. We cannot distinguish members.'],
  ['offline-stream', 'Members stream music from the cloud. The building is completely offline.'],
])('recognises another phrasing for %s', (id, text) => {
  const r = analyze(text);
  expect(r.findings.filter(f => f.dependency === id && !f.dismissed)).toHaveLength(1);
  expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
});

it.each([
  ['local-edits', 'My changes should appear automatically when I sign in on my phone. Changes must never leave the original browser. I only use one device.'],
  ['ad-rights', 'Use the logo in a paid ad. Our stock music is licensed for private use only.'],
  ['ad-rights', 'Use a song in a paid ad. The licence no longer excludes advertising.'],
  ['publish-permission', 'Only an administrator may publish pages. Please take the pages to our manager yourself.'],
  ['visitor-contact', 'Only anonymous visit totals are available. Contact everyone who left a public review.'],
  ['visitor-contact', 'We have only anonymous visit totals for last year. Email each customer who abandoned a basket in the future. We will collect customer email addresses at checkout.'],
  ['repeat-customers', 'Count buyers who ordered twice. Our receipts are anonymous but have a stable customer ID.'],
  ['repeat-customers', 'Count orders over two months. We cannot link orders to individual buyers.'],
  ['publish-permission', 'Only the site administrator can publish pages. Please let our site administrator publish the pages.'],
  ['publish-permission', 'Only the owner may publish. Please draft the content yourself and our owner will publish it.'],
  ['live-service', 'Fetch the latest queue length from the cloud dashboard when online. During the show the display is isolated from all networks.'],
  ['live-service', 'Refresh the latest queue number from a local sensor every hour. The display is isolated from the network.'],
  ['ad-rights', 'Use this song in a sponsored video. The licence permits advertising and personal use.'],
  ['ad-rights', 'Use this song in a sponsored video. The photos are licensed for personal use only.'],
  ['ad-rights', 'Use the photo in a paid ad. We have not checked the licence yet.'],
  ['local-edits', 'Changes must never leave the original browser. Show them automatically when I log in again on this device.'],
  ['visitor-contact', 'We have only anonymous visit totals. Email the weekly totals to our manager.'],
  ['visitor-contact', 'We retain a daily count and contact details for customers. Text a follow-up to each shopper who left an item in their cart.'],
  ['draft-transfer', 'Drafts are saved on the original device and backed up to the cloud. Let users resume the form on another device.'],
  ['automatic-debits', 'Each payment requires no manual approval. Charge members automatically each week.'],
  ['repeat-customers', 'Report repeat customer rate. There are no customer data leaks.'],
  ['inventory-feed', 'Our only source is a daily stock export. Show live stock photos on the home page.'],
  ['inventory-feed', 'Provide real-time inventory. In addition, email a weekly stock export.'],
  ['draft-transfer', 'Drafts must remain on the original device only. Finish the form on another device in phase 2.'],
  ['repeat-customers', 'Report the repeat customer rate by quarter. We have no customer records for last year, but do have them for this quarter.'],
  ['automatic-debits', 'Charge members automatically each week. Our manager approves each payment to designers.'],
  ['automatic-debits', 'Every payment requires manual approval. Do not charge members automatically.'],
  ['offline-booking', 'Prevent double bookings. Our ticket counters work offline but share a local network.'],
  ['suppression-list', 'Retain all opt-outs. Delete all subscriber records except opt-outs.'],
  ['nearest-branch', 'Automatically show the closest shop. We never use location data for advertising.'],
  ['payment-reference', 'Automatically match payments to invoices. We have only the amount and date. Our payment amounts are unique each day.'],
  ['payment-reference', 'Should we automatically link payments to orders? We have only date and amount. Two tenants send the same rent on the same day.'],
  ['attendance-proof', 'Issue certificates only to attendees. No attendance records are available in advance.'],
  ['remote-alerts', 'Send instant text alerts. There should be no external links in any text message.'],
  ['remote-alerts', 'Send instant email alerts. No external communication is allowed for marketing.'],
  ['private-indexing', 'Google must index the full text of articles. Reports require a staff login.'],
  ['write-access', 'Automatically update order status in our ERP. The CRM API is read-only.'],
  ['unique-vote', 'Allow one vote per student. Keep each ballot anonymous.'],
  ['offline-stream', 'Stream music from the website. The office has no internet connection after hours. Only play music during office hours.'],
])('ignores compatible scope for %s', (id, text) => {
  expect(analyze(text).findings.some(f => f.dependency === id && !f.dismissed)).toBe(false);
});
