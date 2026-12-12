import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const siteDeliverables = (text: string) =>
  analyze(text).findings.filter((f) => f.decision === 'deliverable' && /site/i.test(f.value));

// A27 follow-up (A5 dev cases qa-009, qa-010): "on site" is a place, and "the booking
// company's site" belongs to someone else; neither is the website to build.
describe('"site" as a place or as somebody else\'s website is not the deliverable', () => {
  it.each([
    'I need you recording the full workshop on site from 9 am to 5 pm on Saturday.',
    'Our photographer will be on site all week to shoot the new rooms for the brochure.',
    'We keep nightly copies on an off-site server, so please edit the clips from there.',
    'Our engineers work at site in Pune, so the forms must work without signal.',
    "Link the Contact button to my existing booking form on the booking company's site.",
    "Customers already book tables on Zomato's site, so the flyer only needs a QR code.",
    'Copy the opening hours from their site into the new menu card.',
  ])('does not confirm a website in %s', (text) => {
    expect(siteDeliverables(text)).toEqual([]);
  });

  it.each([
    'We need a site for our bakery with an order form.',
    "Please build our company's site with a contact page.",
    "Put the new price list on our company's site by Friday.",
    'Our client needs their site rebuilt before the sale.',
    'Our client wants a booking button on their site, built in Webflow.',
    'Can you make a simple site for my yoga classes?',
  ])('still confirms the website in %s', (text) => {
    expect(siteDeliverables(text).length).toBeGreaterThan(0);
  });
});
