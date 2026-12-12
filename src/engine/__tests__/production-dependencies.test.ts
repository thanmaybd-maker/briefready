import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { PRODUCTION_DEPENDENCIES } from '../production-dependencies';

const examples = {
  'asset-deadline': 'Deliver the final booklet with the portraits by noon on Thursday. The studio will send the approved photos at 12:30 pm that same Thursday.',
  'hourly-budget': 'Film our entire conference from 10:30 am to 4 pm. We charge $60 per hour and the total budget for filming is $310.',
  'form-capacity': 'Collect 121 survey responses this month through a single form. The plan limits submissions to 120 per month.',
  'collection-window': 'The survey launches on Tuesday. We need five full days of data after launch. Deliver the completed report on Thursday of the same week.',
  'print-bleed': 'We need full bleed printing for the flyers. The printer always leaves a 4 mm white margin. No trimming allowed.',
  'footage-deadline': 'The final video must be delivered by 5:15 pm on Friday. Include the live announcement at 5:45 pm that same Friday.',
  'caption-source': 'Provide live captions for the discussion. Our remote team receives only a silent video feed with no audio or transcript.',
  'image-links': 'Make each product clickable so it opens its order page. The only allowed file format is a flattened JPEG.',
  'price-allocation': 'The total price is capped at ₹125 per kit. Set aside ₹35 for packing and reserve at least ₹100 for materials from that price.',
  'measurement-scale': 'Calculate the exact height in centimetres from a single photo. There is no scale or reference object.',
  'courier-delay': 'Guarantee same-day delivery of each order. Our only courier delivers no earlier than the day after pickup.',
  'recording-slot': 'We have a 40-second slot. Both clips are 21 seconds each. Play both clips in full at normal speed back to back.',
  'text-layer': 'Readers need selectable text throughout the archive. No text layer or transcription is permitted.',
  'display-input': 'Use the display-only monitor with no input devices. Visitors must enter their phone number on the screen.',
  'unit-budget': 'Please edit 12 videos for our channel. Your quote is ₹2,000 per video and the total budget is ₹20,000.',
};

describe('production constraints', () => {
  it('covers every production rule', () => {
    expect(Object.keys(examples).sort()).toEqual(PRODUCTION_DEPENDENCIES.map(r => r.id).sort());
  });

  it.each(Object.entries(examples))('%s gives one question grounded in the request', (id, text) => {
    const review = analyze(text);
    const hits = review.findings.filter(f => f.dependency === id && !f.dismissed);
    expect(hits).toHaveLength(1);
    const gap = hits[0]!;
    expect(gap).toMatchObject({ kind: 'tension', label: 'unclear' });
    expect(gap.spans).toHaveLength(2);
    expect(verifyGrounding(text, review.findings, review.brief).ok).toBe(true);
    expect(review.questions.some(q => gap.spans.every(s => q.text.includes(s.text)))).toBe(true);
  });

  it.each([
    ['asset-deadline', 'We will share the illustrations at 3pm on Thursday. Deliver the brochure with these illustrations by 2pm on Thursday.'],
    ['asset-deadline', 'We will release the product images at 4 pm on Monday. Send the finished brochure with those images by noon that same Monday.'],
    ['asset-deadline', 'The logo arrives at noon on Saturday. We must deliver the packaging with that logo by 11:45 am on Saturday.'],
    ['footage-deadline', 'Include the closing ceremony at noon on Monday. The video is due by 11 am on Monday.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon, including breaks. It costs $70 per hour and we have $199 total for filming.'],
    ['hourly-budget', 'Cover the photography from 9:45 am to noon. It costs $40 per hour and I have $89.99 total for photography.'],
    ['hourly-budget', 'We agreed ₹850 an hour and I have ₹3,300 total for filming. Please handle recording the event from 8 am to noon.'],
    ['hourly-budget', 'Provide video coverage from 09:00 to 12:30. The rate is £40/hour and we have £139 for video coverage.'],
    ['form-capacity', 'We need 375 entries in a single month using our registration form. It stops accepting responses at 300 a month.'],
    ['form-capacity', 'Collect 95 submissions this month using a single form. The form allows only 75 per month.'],
    ['form-capacity', 'Collect 1,250 individual replies this month with our only form. The form stops taking entries at 1,200 per month.'],
    ['collection-window', 'Base the analysis on 8 full days of feedback after opening. We need the final report for the Friday meeting in that same week.'],
    ['footage-deadline', 'The final reel should play in the theatre by 7 pm on Sunday. Please make sure the award presentation at 9 pm that same Sunday appears in the film.'],
    ['price-allocation', 'We cap each tray at ₹55.75. Allocate ₹15.50 to transport and ₹40.26 to food.'],
    ['price-allocation', 'The association caps each order at ₹95 with transport included. Please allow ₹27 for shipping and leave at least ₹72 from that order for stock.'],
    ['recording-slot', 'They sold us a 55 second slot. I have two voiceovers and each is 29 seconds long. Please use both recordings in full at their original speed, one after the other.'],
    ['image-links', 'Each item in the saved catalogue should be clickable. PNG only for delivery.'],
    ['print-bleed', 'Run the design to all edges of the sheet. Our printer leaves a border on every side. Use the sheets without cutting.'],
    ['footage-deadline', 'Include the opening concert at 7pm on Friday 8 January 2027. Deliver the video by 4pm on Friday 8 January 2027.'],
    ['footage-deadline', 'Deliver the film by 11:59 am. Use footage from the ceremony at 12:01 pm the same day.'],
    ['footage-deadline', 'Include the concert at 17:30 on Tuesday. The finished video is due by 16:50 on Tuesday.'],
    ['caption-source', 'Word-for-word captions must appear as the speakers talk. The only feed available is a silent view of the slides.'],
    ['image-links', 'Tapping a chair in the catalogue must open the shop page. Provide the artwork only as a plain PNG.'],
    ['price-allocation', 'We cap each package at $1,200. Allow $490 for shipping and leave at least $711 for the goods.'],
    ['measurement-scale', 'From one photograph without a reference object, calculate the real width to the nearest millimetre.'],
    ['courier-delay', 'Orders placed by lunch must be in hand that same evening. The courier’s earliest delivery is next day.'],
    ['recording-slot', 'A 1 minute slot is booked. The three recordings are 23 seconds each. Use all recordings uncut at original speed in sequence.'],
    ['recording-slot', 'This is a 45 second slot. One clip lasts 24 seconds and the other lasts 27 seconds. Play both clips in full at original speed one after the other.'],
    ['text-layer', 'Let people select and copy paragraphs as text. Our contract rules out any machine-readable text layer.'],
    ['display-input', 'Guests have to type a PIN on that screen. It is a display only unit without touch or other input.'],
  ])('%s also handles %s', (id, text) => {
    expect(analyze(text).findings.some(f => f.dependency === id)).toBe(true);
  });

  it.each([
    ['price-allocation', 'The printing cost is capped at $100. Allocate $80 for printing and $70 for delivery.'],
    ['price-allocation', 'The cap for shipping is £60. Allocate £40 for shipping and £50 for the product.'],
    ['footage-deadline', 'Include the opening concert at 7pm on Friday 8 January 2027. Deliver the video by 4pm on Friday 15 January 2027.'],
    ['footage-deadline', 'Include the concert at 7pm IST on Friday. Deliver the film by 4pm GMT on Friday.'],
    ['footage-deadline', 'The finished video is due by 4 pm next Friday. Include the ceremony at 7 pm this Friday.'],
    ['footage-deadline', 'The finished video is due by 12:30 pm on Wednesday. Include the concert at 12:15 pm on Wednesday.'],
    ['price-allocation', 'We cap each tray at ₹55.76. Allocate ₹15.50 to transport and ₹40.26 to food.'],
    ['price-allocation', 'The contract caps each delivery at ₹1k. Allocate ₹10 to tax and ₹300 to labour.'],
    ['price-allocation', 'Delivery is capped at ₹30. The marketing budget is ₹800 for flyers and ₹900 for adverts.'],
    ['price-allocation', 'Price is capped at $130. Set aside $50 for shipping and reserve up to $85 for stock.'],
    ['recording-slot', 'A 0.3 second slot. Two clips last 0.1 seconds and 0.2 seconds. Play both clips in full at normal speed in sequence.'],
    ['recording-slot', 'The slot is 90 seconds long. Two clips are 30 seconds each. Use both clips in full at normal speed in sequence.'],
    ['image-links', 'Our website must have clickable products. Please provide the logo only as a PNG.'],
    ['display-input', 'Use a display-only TV for announcements. Visitors can enter a code on the screen of their mobile phone.'],
    ['asset-deadline', examples['asset-deadline'].replace('12:30 pm', '11:30 am')],
    ['asset-deadline', examples['asset-deadline'].replace('12:30 pm', '12 pm')],
    ['asset-deadline', examples['asset-deadline'].replace('the portraits', 'the logo')],
    ['asset-deadline', examples['asset-deadline'].replace('with the portraits', 'without the portraits')],
    ['asset-deadline', examples['asset-deadline'].replace('by noon on Thursday', 'by noon on Friday')],
    ['hourly-budget', 'Provide video coverage from 9 am to noon, excluding breaks. It costs $70 per hour and we have $199 total for filming.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. Photography is $80 per hour and we have $200 for video coverage.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. Filming costs $80 per hour and the total for catering is $200.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. The editor costs $80 per hour and we have $200 for video coverage.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. The rate is $80 per hour and we have $200 for photography.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. The rate is $80 per hour and we have $200 for travel. We can pay whatever video coverage costs.'],
    ['hourly-budget', 'Provide video coverage from 9 am to noon. The rate is $80 per hour and we have $200 for video coverage plus one free hour.'],
    ['hourly-budget', examples['hourly-budget'].replace('$310', '$330')],
    ['hourly-budget', examples['hourly-budget'].replace('$310', '$410')],
    ['hourly-budget', examples['hourly-budget'].replace('$310', '€310')],
    ['hourly-budget', examples['hourly-budget'].replace('for filming', 'for editing')],
    ['hourly-budget', examples['hourly-budget'].replace('10:30 am', '10:30 pm')],
    ['hourly-budget', examples['hourly-budget'].replace('entire', 'first hour of the')],
    ['hourly-budget', examples['hourly-budget'].replace('entire', 'first two hours of the')],
    ['form-capacity', examples['form-capacity'].replace('submissions', 'newsletters')],
    ['form-capacity', examples['form-capacity'] + ' We can use a second form.'],
    ['form-capacity', examples['form-capacity'].replace('121', '120')],
    ['form-capacity', examples['form-capacity'].replace('121', '100')],
    ['form-capacity', examples['form-capacity'].replace('this month', 'over three months')],
    ['form-capacity', examples['form-capacity'].replace('per month', 'per day')],
    ['form-capacity', examples['form-capacity'].replace('a single form', 'two forms')],
    ['collection-window', examples['collection-window'].replace('five', 'two')],
    ['collection-window', examples['collection-window'].replace('five', 'one')],
    ['collection-window', examples['collection-window'].replace('same week', 'following week')],
    ['collection-window', examples['collection-window'].replace('completed report', 'preliminary report')],
    ['print-bleed', 'We want full bleed. The printer leaves a white border but we can trim the sheets after printing.'],
    ['print-bleed', 'We want a white margin printed on the design. No trimming.'],
    ['footage-deadline', 'The final video is due by 4 pm on Thursday. Include the concert at 10 am on Thursday.'],
    ['footage-deadline', 'Deliver the film by 9 am on Friday. Include the live event at 10 pm on Thursday.'],
    ['footage-deadline', 'The final video must be delivered by 8 am. Include the highlights from the 9 pm concert.'],
    ['caption-source', 'Provide live captions. The video is silent but we provide a separate audio feed.'],
    ['image-links', 'Make the product images clickable on our website. We can supply the artwork only as PNG.'],
    ['price-allocation', examples['price-allocation'].replace('₹125', '₹135')],
    ['price-allocation', examples['price-allocation'].replace('₹125', '₹140')],
    ['price-allocation', examples['price-allocation'].replace('₹35', '$35')],
    ['price-allocation', 'The total price is capped at ₹125 per kit. Reserve ₹90 for supplies or ₹95 for a ready-made pack.'],
    ['measurement-scale', 'From a single photo without a reference object, do not calculate the actual dimensions.'],
    ['measurement-scale', 'From a single photo without a reference object, show the exact width in pixels.'],
    ['measurement-scale', 'Show the width in pixels from a single photo without any reference object.'],
    ['measurement-scale', 'Measure the exact height from one photo without camera data. A ruler will be in the frame.'],
    ['courier-delay', 'Guarantee same-day dispatch. Courier delivery is next day only.'],
    ['courier-delay', 'Guarantee same-day delivery for local orders. The courier delivers next day elsewhere.'],
    ['recording-slot', examples['recording-slot'].replace('40-', '42-')],
    ['recording-slot', examples['recording-slot'].replace('40-second', '1-minute')],
    ['recording-slot', examples['recording-slot'].replace('back to back', 'simultaneously')],
    ['text-layer', 'Readers need selectable text. No OCR required because we already have typed transcripts.'],
    ['text-layer', 'Readers need selectable text. We can add a hidden text layer through OCR.'],
    ['display-input', 'The screen is display only with no touch. Guests enter a code on their phone.'],
  ])('%s stays quiet for %s', (id, text) => {
    expect(analyze(text).findings.filter(f => f.dependency === id)).toEqual([]);
  });
});
