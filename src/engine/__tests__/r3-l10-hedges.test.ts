// L10: request-side doubt the engine still confirmed (critic review 11 Dec + cross-model read-back, no longer unseen).
// Each pattern is tested on wording that is not the wording that exposed it.
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const confirmed = (req: string) => analyze(req, { now: NOW }).findings.filter((f) => f.label === 'confirmed');
const confirmedText = (req: string) => confirmed(req).map((f) => `${f.decision}:${f.value}`).join(' | ');
const excluded = (req: string) => confirmed(req).filter((f) => f.decision === 'exclusions').map((f) => f.value).join(' | ');

function neverConfirmed(cases: [string, RegExp][]) {
  for (const [req, item] of cases) {
    const hits = confirmed(req).filter((f) => f.decision !== 'deliverable' && item.test(String(f.value)));
    expect(hits.map((f) => `${f.decision}:${f.value}`), req).toEqual([]);
  }
}

describe('L10 another business or an old site is a reference, not a request', () => {
  it('"Like X has Y" and "X jaise" do not confirm Y', () => {
    neverConfirmed([
      ['Need a site for my cafe. Like Zomato has reviews.', /review/i],
      ['Salon website with services page. Like Nykaa does, a wishlist for products.', /wishlist/i],
      ['Gym site with timetable. Cult.fit jaise live class booking dikhta hai, mast hai.', /booking/i],
      ['Bakery site with menu. I love the live order tracking like Swiggy has, very classy.', /tracking/i],
    ]);
  });
  it('what the client had before is history, not scope', () => {
    neverConfirmed([
      ['Temple website with timings. Last time we had a photo gallery that broke.', /gallery/i],
      ['Clinic site with doctor profiles. Earlier we ran a blog on Blogger, nobody read it.', /blog/i],
      ['School site with notices. We used to have an online fee portal.', /fee|payment/i],
    ]);
  });
});

describe('L10 someone else\'s idea, by any role', () => {
  it('a CA, an IT guy or an in-law suggesting is not the client asking', () => {
    neverConfirmed([
      ['Bakery website. My CA says add a blog.', /blog/i],
      ['Shop site with catalogue. Our IT guy suggested a chatbot.', /chat/i],
      ['Dairy landing page. My father-in-law keeps saying put a live camera feed.', /camera|feed|video/i],
    ]);
  });
});

describe('L10 a question is not a requirement', () => {
  it('"can we add", "is it possible", "should we" stay open', () => {
    neverConfirmed([
      ['Clinic website. Can we add Google Maps?', /map/i],
      ['Boutique site with lookbook. Is it possible to add a size chart?', /size/i],
      ['Cafe site with menu. Should we have online ordering?', /order/i],
      ['Gym site with timetable. Btw can you also do SEO? Just asking what you charge.', /seo/i],
    ]);
  });
  it('a polite request for the site itself still confirms its items', () => {
    expect(confirmedText('Can you build a website for my bakery with an online menu and a contact form?')).toMatch(/contact form/i);
  });
});

describe('L10 conditions keep an item open', () => {
  it('only if, unless, as long as, if the budget, agar ... toh', () => {
    neverConfirmed([
      ['Gym website with timetable. Online payments only if it is free.', /payment/i],
      ['Shop site with catalogue. Unless it costs more, add a wishlist.', /wishlist/i],
      ['Shop site with catalogue. Agar budget ho toh blog bhi.', /blog/i],
      ['Studio site with gallery. A booking calendar as long as it stays cheap.', /calendar|booking/i],
      ['Dairy site with plans. If our grant clears, a delivery tracker too.', /track/i],
    ]);
  });
  it('a condition about the visitor is a feature rule, not doubt', () => {
    expect(confirmedText('Bakery site. Customers should be able to pay online if they want.')).toMatch(/pay/i);
  });
});

describe('L10 doubt words the engine missed', () => {
  it('tentatively, provisionally, not mandatory, good to have', () => {
    neverConfirmed([
      ['Tentatively, five pages.', /5 pages|five/i],
      ['Cafe site with menu. Provisionally a blog too.', /blog/i],
      ['Cafe site with menu. Not mandatory: blog', /blog/i],
      ['Cafe site with menu. Good to have: photo gallery', /gallery/i],
    ]);
  });
  it('a doubt right after the item, in brackets or after a comma', () => {
    neverConfirmed([
      ['Cafe site with menu. Blog (maybe).', /blog/i],
      ['Cafe site with menu. Gallery, maybe.', /gallery/i],
      ['Cafe site with menu. Newsletter signup (optional)', /newsletter/i],
    ]);
  });
  it('an invisible character inside the doubt word does not hide it', () => {
    neverConfirmed([
      ['Cafe site with menu page. Blog, may\u200Bbe.', /blog/i],
      ['Cafe site with menu page. Per\u200Chaps a photo gallery.', /gallery/i],
    ]);
  });
  it('a doubt alone on the line above, with LF or CRLF', () => {
    neverConfirmed([
      ['Cafe site with menu.\nMaybe\na blog', /blog/i],
      ['Cafe site with menu.\r\nMaybe\r\na photo gallery', /gallery/i],
      ['Cafe site with menu page. Maybe\r\na blog', /blog/i],
      ['Cafe site with menu page. Perhaps\na photo gallery', /gallery/i],
    ]);
  });
  it('the doubt stays local: the menu is still confirmed', () => {
    expect(confirmedText('Cafe site with menu page. Maybe\r\na photo gallery')).toMatch(/menu/i);
    expect(confirmedText('Cafe site with menu page. Blog (maybe).')).toMatch(/menu/i);
    expect(confirmedText('Cafe site with a menu page and a contact form. Can we add Google Maps?')).toMatch(/contact form/i);
  });
});

describe('L10 ruling things out', () => {
  it('"anything but X" rules X out', () => {
    expect(excluded('Salon site with services. Anything but a chatbot.')).toMatch(/chat/i);
  });
  it('"don\'t host it on X" rules X out and does not settle hosting', () => {
    const req = 'Cafe site with menu. Don\'t host it on GoDaddy.';
    expect(excluded(req)).toMatch(/godaddy/i);
    expect(confirmed(req).filter((f) => f.decision === 'hosting')).toEqual([]);
  });
  it('do not list / accept / show X rules X out', () => {
    expect(excluded('Dairy site with milk plans. Do not list paneer or cheese.')).toMatch(/paneer|cheese/i);
    expect(excluded('NGO site with donations. Do not accept foreign currency donations.')).toMatch(/foreign/i);
  });
});
