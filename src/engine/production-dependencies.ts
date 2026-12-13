import type { DependencyRule } from './dependencies';

const ask = (question: string) => (a: string, b: string) => `You wrote "${a}" and "${b}". ${question}`;

// Do not infer a day from the order of sentences. A timestamp without a day
// may refer to yesterday's recording, or to tomorrow's deadline.
const CLOCK = /\b(\d{1,2})(?::([0-5]\d))?\s*([ap]m)?\b/gi;
const WEEKDAY = /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
function minutes(clause: string): number | undefined {
  const times = [...clause.replace(/\bnoon\b/gi, '12 pm').matchAll(CLOCK)].filter(m => m[2] || m[3]);
  if (times.length !== 1) return;
  const [, hour, minute, period] = times[0]!;
  const h = Number(hour);
  if (period ? h === 0 || h > 12 : h > 23) return;
  const hours = period ? h % 12 + (period.toLowerCase() === 'pm' ? 12 : 0) : h;
  return hours * 60 + Number(minute ?? 0);
}
function eventAfterDeadline(event: string, delivery: string): boolean {
  if (/\b(?:next|last|previous|following)\s+\w+day\b/i.test(event + ' ' + delivery)) return false;
  // Matching weekdays are insufficient when the client gave dates or time zones.
  const date = /\b(?:\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}(?:\s+\d{4})?|[a-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,4}[-/]\d{1,2}[-/]\d{1,4})\b/i;
  const zone = /\b(?:UTC|GMT|IST|[ECMP][SD]T|CEST|CET|BST|AEST)\b/i;
  const stamp = (phrase: string) => phrase.replace(CLOCK, (m, _h, min, period) => min || period ? ' ' : m)
    .replace(WEEKDAY, ' ').match(date)?.[0].toLowerCase();
  if (stamp(event) !== stamp(delivery) || event.match(zone)?.[0].toLowerCase() !== delivery.match(zone)?.[0].toLowerCase()) return false;
  const day = event.match(WEEKDAY)?.[0].toLowerCase();
  const due = delivery.match(WEEKDAY)?.[0].toLowerCase();
  if (day && due ? day !== due : !/\bsame day\b/i.test(event + ' ' + delivery)) return false;
  const at = minutes(event);
  const by = minutes(delivery);
  return at !== undefined && by !== undefined && at > by;
}

const MONEY = /([₹$£€]|INR\b|Rs\.?)\s*(\d[\d,]*(?:\.\d{1,2})?)(?![\da-z]|[.]\d)/gi;
const CAP = new RegExp(String.raw`\b(?:caps?|capped|ceiling|limit(?:ed)?|maximum)\b[^.!?;\n]{0,55}?${MONEY.source}`, 'i');
const ALLOCATION = new RegExp(String.raw`\b(?:allow|allocate|reserve|leave|set aside|earmark)\b[^.!?;\n]{0,30}?${MONEY.source}[^.!?;\n]{0,70}?\band\b[^.!?;\n]{0,45}?${MONEY.source}`, 'i');
function exceedsCap(request: string, ceiling: string): boolean {
  const cap = ceiling.match(CAP)?.[0];
  const allocation = request.match(ALLOCATION)?.[0];
  // A line-item ceiling is not the combined budget for the two allocations.
  const category = /\b(?:printing|delivery|shipping|packing|packaging|transport|materials?|labou?r|food|tax|design|advertising)\b/i;
  if (category.test(ceiling.split(/\b(?:with|including|includes)\b/i)[0]!) && !/\b(?:overall|total|combined|all-in)\b/i.test(ceiling)) return false;
  if (!cap || !allocation || /\b(?:or|up to|at most|outside|extra|optional)\b/i.test(allocation)) return false;
  const prices = [...(cap + ' ' + allocation).matchAll(MONEY)];
  if (prices.length !== 3 || new Set(prices.map(m => m[1]!.toLowerCase())).size !== 1) return false;
  const cents = prices.map(m => Math.round(Number(m[2]!.replaceAll(',', '')) * 100));
  return cents.every(Number.isSafeInteger) && cents[1]! + cents[2]! > cents[0]!;
}

const PHOTO = /\b(?:portraits?|headshots?|photos?|photographs?|pictures?|images?)\b/i;
function missingAssets(job: string, handoff: string): boolean {
  const sameKind = [PHOTO, /\blogos?\b/i, /\billustrations?\b/i, /\b(?:copy|manuscript|text)\b/i]
    .some(kind => kind.test(job) && kind.test(handoff));
  return sameKind && eventAfterDeadline(handoff, job);
}

// Require the work, its rate and the budget to describe the same activity.
// Multiplying both sides by 60 avoids rounding fractional hours to whole hours.
const WORK_RANGE = /\b(?:film(?:ing)?|record(?:ing)?|video coverage|photograph(?:y|ing)?)\b[^.!?;\n]{0,65}\bfrom\s+((?:\d{1,2}(?::\d{2})?\s*(?:[ap]m)?|noon))\s*(?:to|until|[-–])\s*(\d{1,2}(?::\d{2})?\s*(?:[ap]m)?|noon)\b/i;
const HOURLY = new RegExp(MONEY.source + String.raw`\s*(?:per|an|/)\s*(?:hour|hr)\b[^.!?;\n]{0,60}?` + MONEY.source, 'i');
function hourlyOverrun(work: string, out: string, text: string): boolean {
  // "and I have …" can start a second clause. Keep the same sentence and
  // match each price separately so the finding quotes both adjacent clauses.
  const first = text.indexOf(out);
  if (first < 0 || first !== text.lastIndexOf(out)) return false;
  const charge = text.slice(first, first + 220).split(/[.!?;](?:\s|$)|\n/)[0]!;
  const range = work.match(WORK_RANGE);
  const prices = [...charge.matchAll(MONEY)];
  if (!range || prices.length !== 2 || !HOURLY.test(charge)) return false;
  const [rate, total] = prices;
  if (!rate || !total || rate[1]!.toLowerCase() !== total[1]!.toLowerCase()) return false;
  const photo = /\bphotograph/i;
  const video = /\b(?:filming|recording|video coverage|videography)\b/i;
  const [scope, other] = photo.test(work) ? [photo, video] : [video, photo];
  const budgetClause = charge.slice(rate.index! + rate[0].length);
  if (!scope.test(budgetClause) || other.test(charge) || !/\b(?:total|budget|cap|have|limit)\b/i.test(charge)) return false;
  if (/\b(?:excluding|except|skip(?:ping)?|minus|unpaid)\b[^.!?;\n]{0,26}\bbreaks?\b/i.test(text)) return false;
  if (/\b(?:discount|overtime|flat fee|editing|editor|travel|venue|transport|free|additional|extra)\b/i.test(work + ' ' + charge)) return false;
  const start = minutes(range[1]!);
  const end = minutes(range[2]!);
  if (start === undefined || end === undefined || end <= start) return false;
  const cents = (m: RegExpMatchArray) => Math.round(Number(m[2]!.replaceAll(',', '')) * 100);
  const bill = cents(rate) * (end - start);
  const budget = cents(total) * 60;
  return Number.isSafeInteger(bill) && Number.isSafeInteger(budget) && bill > budget;
}

const TARGET = /\b(?:collect|receive|capture|need|gather|expect|obtain)\s+(?:at least )?(\d[\d,]*)\s+(?:\w+\s+){0,2}(?:responses|entries|replies|submissions|registrations)\b/i;
const CAPACITY = /\b(?:stops? (?:taking|accepting)|limits?|caps?|maximum of|accepts? only|allows? only)\b[^.!?;\n\d]{0,45}(\d[\d,]*)\s+(?:(?:responses|entries|replies|submissions|registrations) )?(?:per|a|each) month\b/i;
function formOverrun(want: string, out: string): boolean {
  if (!/\b(?:form|responses|entries|replies|submissions|registrations)\b/i.test(out)) return false;
  if (!/\bform\b/i.test(want) || !/\b(?:this|one|a single|each|per) month\b/i.test(want)) return false;
  if (/\b(?:additional|second|another|other|extra|upgraded|alternate|different)\b/i.test(want + ' ' + out)) return false;
  const target = Number(want.match(TARGET)?.[1]?.replaceAll(',', ''));
  const capacity = Number(out.match(CAPACITY)?.[1]?.replaceAll(',', ''));
  return Number.isSafeInteger(target) && Number.isSafeInteger(capacity) && target > capacity;
}

const COLLECTION = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:full|complete|whole)\s+days?\s+of\s+(?:survey\s+)?(?:data|responses|feedback|entries|collection|replies)\s+after\s+(?:the\s+)?(?:launch|opening|start)\b/i;
function collectionOverrun(want: string, report: string, text: string): boolean {
  if (!/\bsame week\b/i.test(report) || /\b(?:preliminary|draft|partial|interim|next|following)\b/i.test(report)) return false;
  const count = want.match(COLLECTION)?.[1]?.toLowerCase();
  if (!count) return false;
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const days = Number(count) || words.indexOf(count);
  const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const start = text.match(/\b(?:launch(?:es)?|opens?|starts?)\s+(?:on\s+)?(\w+day)\b/i)?.[1]?.toLowerCase();
  const end = report.match(WEEKDAY)?.[0].toLowerCase();
  if (!end) return false;
  // Even the earliest possible launch this week gives at most six full days.
  if (!start) return days > 6;
  const from = weekdays.indexOf(start);
  const to = weekdays.indexOf(end);
  return from >= 0 && to >= from && days > to - from;
}

const DURATION = /\b(\d+(?:\.\d+)?)\s*[- ]?\s*(minutes?|mins?|seconds?|secs?|s)\b/gi;
const SLOT = /\b\d+(?:\.\d+)?\s*[- ]?\s*(?:minutes?|mins?|seconds?|secs?|s)\s+(?:ad |radio |airtime )?slot\b/i;
function overflowsSlot(text: string): boolean {
  if (!/\b(?:back[ -]to[ -]back|in sequence|one after (?:the )?other|consecutively|sequentially)\b/i.test(text)
    || !/\b(?:original|normal|recorded)\s+speed\b/i.test(text)
    || !/\b(?:in full|uncut|untrimmed|complete)\b/i.test(text)) return false;
  // Compare integer milliseconds so 0.1s + 0.2s fits a 0.3s slot exactly.
  const asMillis = (m: RegExpMatchArray) => Math.round(Number(m[1]) * (/^m/i.test(m[2]!) ? 60_000 : 1000));
  const slot = text.match(SLOT)?.[0];
  if (!slot) return false;
  const limit = asMillis([...slot.matchAll(DURATION)][0]!);
  const body = text.replace(SLOT, '');
  const times = [...body.matchAll(DURATION)].map(asMillis);
  if (times.length === 2 && /\b(?:both|two|2)\b/i.test(body)) return times[0]! + times[1]! > limit;
  if (times.length !== 1 || !/\beach\b/i.test(body)) return false;
  const count = body.match(/\b(both|two|three|four|five|six|\d+)\s+(?:recordings|clips|tracks|voiceovers|segments)\b/i)?.[1]?.toLowerCase();
  if (!count) return false;
  const words: Record<string, number> = { both: 2, two: 2, three: 3, four: 4, five: 5, six: 6 };
  return (words[count] ?? Number(count)) * times[0]! > limit;
}

/**
 * A count of work items and a unit rate against the total (A6 a6-008, after its first run): "There are 150
 * sarees to be listed", "₹120 per product page", "₹15,000 in total". The count must be the object of the work
 * ("edit 12 videos", "150 sarees to be listed"); the rate's unit must name the same thing ("per video"), or be a
 * generic product or listing when the count is listed, or be "each" beside the only count. Same currency only.
 */
const WORK_COUNT = String.raw`(?:\b(?:list|make|design|create|write|edit|shoot|film|produce|translate|print|build|draw|illustrate|record|need|want|deliver|support|include|cover|with|having|featuring)\s+(?:(?:the|all|our|about|around|approx(?:imately)?|best)\s+){0,2}(\d[\d,]*)\s+((?:[a-z][\w-]*\s+){0,2}?[a-z][\w-]*?s)\b|\b(\d[\d,]*)\s+((?:[a-z][\w-]*\s+){0,2}?[a-z][\w-]*?s)\s+(?:to\s+be\s+[a-z]+ed|that\s+need)\b)`;
// A ceiling counts as the total too: "do not go above ₹60,000 for the whole run" (A7 a7-009), "keep it within $1,000".
const TOTAL_CUE = String.raw`\b(?:total|overall|budget|all-?in(?:clusive)?|altogether|in\s+all|spend|cap(?:ped)?|ceiling|limit|max(?:imum)?|within|(?:not|never)\s+(?:go\s+)?(?:above|over|beyond|exceed))\b`;
const TOTAL_BUDGET = new RegExp(String.raw`${TOTAL_CUE}[^.!?;\n]{0,40}?${MONEY.source}|${MONEY.source}[^.!?;\n]{0,40}?${TOTAL_CUE}`, 'i');
const UNIT_RATE = new RegExp(MONEY.source + String.raw`\s*(?:(?:per|a|an|\/)\s*((?:[a-z][\w-]*\s+){0,1}?[a-z][\w-]*)|(each|apiece))\b`, 'gi');
const NOT_WORK_UNIT = /^(?:day|week|month|year|hour|hr|minute|min|second|sec|lakh|crore|rupee|dollar|percent|kg|km|people|person|member|user|customer|student|guest|visitor|employee|staff)$/;
const GENERIC_UNIT = /^(?:item|product|listing|piece|entry)$/;
const amount = (s: string) => Number(s.replaceAll(',', ''));
function singular(word: string): string {
  const s = word.toLowerCase();
  if (s === 'eps' || s === 'ep') return 'episode';
  if (s.endsWith('ies')) return s.slice(0, -3) + 'y';
  if (/(?:ch|sh|x|ss)es$/.test(s)) return s.slice(0, -2);
  return s.endsWith('s') && !s.endsWith('ss') ? s.slice(0, -1) : s;
}
const lastWord = (phrase: string) => phrase.trim().split(/\s+/).pop() ?? '';
function unitOverrun(want: string, out: string, text: string): boolean {
  if (/\b(?:discount|bulk|package\s+(?:price|deal|rate)|negotiable|flexible)\b/i.test(text) || !TOTAL_BUDGET.test(out)) return false;
  const totals = [...out.matchAll(MONEY)].filter((m) => {
    const after = out.slice(m.index! + m[0].length, m.index! + m[0].length + 14);
    return !/^\s*(?:per|a|an|each|apiece|\/)\b/i.test(after);
  });
  const counts = [...want.matchAll(new RegExp(WORK_COUNT, 'gi'))]
    .map((m) => ({ n: amount(m[1] ?? m[3] ?? ''), noun: singular(lastWord(m[2] ?? m[4] ?? '')), raw: (m[2] ?? m[4] ?? '').toLowerCase() }))
    .filter((c) => Number.isSafeInteger(c.n) && c.n > 1 && !NOT_WORK_UNIT.test(c.noun));
  if (!counts.length || !totals.length) return false;
  for (const r of text.matchAll(UNIT_RATE)) {
    const rate = amount(r[2]!);
    const rawUnit = (r[3] ?? '').trim();
    const unit = r[4] ? 'each' : singular(lastWord(rawUnit));
    const firstUnit = r[4] ? 'each' : singular(rawUnit.split(/\s+/)[0] ?? '');
    for (const t of totals) {
      const total = amount(t[2]!);
      if (t[1]!.toLowerCase() !== r[1]!.toLowerCase() || !(rate > 0 && rate < total)) continue;
      for (const c of counts) {
        const tie = unit === 'each' ? counts.length === 1
          : unit === c.noun || (firstUnit.length >= 3 && firstUnit === c.noun)
            || (GENERIC_UNIT.test(unit) && /\b(?:list|listed|listing|catalog(?:ue)?)\b/i.test(want));
        if (tie && c.n * rate > total) return true;
      }
    }
  }
  return false;
}

export const PRODUCTION_DEPENDENCIES: DependencyRule[] = [
  {
    id: 'asset-deadline', title: 'Required assets arrive after delivery', decision: 'deadline',
    needs: 'the approved material before delivery',
    want: /\b(?:finished|final|deliver|send|print|publish)\b[^.!?;\n]{0,60}\b(?:with|including|using)\b[^.!?;\n]{0,45}\bby\s+(?:noon|\d{1,2}(?::\d{2})?\s*(?:[ap]m)?)\b/i,
    rulesOut: /\b(?:release|send|share|supply|provide|arrives?|available)\b[^.!?;\n]{0,70}\bat\s+(?:noon|\d{1,2}(?::\d{2})?\s*(?:[ap]m)?)\b/i,
    wantVeto: /\b(?:draft|placeholder|temporary|sample|optional)\b/i,
    pairVeto: (want, out) => !missingAssets(want, out),
    ask: ask('Can we get the material earlier or move the final delivery time?'),
  },
  {
    id: 'hourly-budget', title: 'Coverage costs more than the budget', decision: 'budget',
    needs: 'a budget covering the requested hours',
    want: WORK_RANGE, rulesOut: new RegExp(MONEY.source, 'i'),
    wantVeto: /\b(?:part of|(?:first|last) (?:\w+ )?hours?|only|optional)\b/i,
    pairVeto: (want, out, text) => !hourlyOverrun(want, out, text),
    ask: ask('Can we shorten the coverage or increase the budget to cover all the hours?'),
  },
  {
    id: 'form-capacity', title: 'Monthly response target exceeds the form limit', decision: 'features',
    needs: 'a form that can accept enough responses in one month',
    want: TARGET, rulesOut: CAPACITY,
    unless: /\b(?:another|a second|an extra|additional|backup)\s+(?:form|channel)|\bupgrade the plan\b/i,
    pairVeto: (want, out) => !formOverrun(want, out),
    ask: ask('Can we increase the form limit, use a second channel or extend collection?'),
  },
  {
    id: 'collection-window', title: 'Report due before data collection ends', decision: 'deadline',
    needs: 'the full collection period before the final report',
    want: COLLECTION,
    rulesOut: /\b(?:finished|final|completed)\s+(?:report|findings|analysis)\b[^.!?;\n]{0,80}\bsame week\b/i,
    pairVeto: (want, out, text) => !collectionOverrun(want, out, text),
    ask: ask('Can we submit preliminary findings first and complete the report when collection ends?'),
  },
  {
    id: 'print-bleed', title: 'Full bleed on an untrimmed sheet', decision: 'deliverable',
    needs: 'borderless printing or trimming',
    want: /\b(?:full[ -]bleed|edge[ -]to[ -]edge|(?:to|reach)\s+all\s+(?:four\s+)?edges\s+of\s+(?:the\s+)?(?:paper|page|sheet))\b/i,
    rulesOut: /\b(?:printer|machine|printing)\b[^.!?;\n]{0,60}\b(?:leaves?|adds?|requires?)\b[^.!?;\n]{0,35}\b(?:margin|border)s?\b/i,
    pairVeto: (_a, _b, text) => !/\b(?:no|without|cannot|can't|won't|do not|don't)(?:\s+any)?\s+(?:trim(?:ming)?|cut(?:ting)?)\b/i.test(text),
    ask: ask('Can we trim the sheets after printing, use a borderless printer or leave a white margin?'),
  },
  {
    id: 'footage-deadline', title: 'Footage available after delivery', decision: 'deadline',
    needs: 'footage recorded before delivery',
    want: /\b(?:include|use footage|feature|make sure)\b[^.!?;\n]{0,105}\bat\s+(?:noon|\d{1,2}(?::\d{2})?\s*(?:[ap]m)?)\b/i,
    rulesOut: /\b(?:film|reel|video|edit|cut|footage)\b[^.!?;\n]{0,65}\bby\s+(?:noon|\d{1,2}(?::\d{2})?\s*(?:[ap]m)?)\b/i,
    pairVeto: (event, delivery) => !eventAfterDeadline(event, delivery),
    ask: ask('Can we deliver the final cut after the event or use earlier footage for this version?'),
  },
  {
    id: 'caption-source', title: 'Live captions without a speech feed', decision: 'content',
    needs: 'live audio or a transcript of the speech',
    want: /\b(?:live|real[ -]time|word[ -]for[ -]word)\s+(?:captions?|captioning|subtitles?)\b/i,
    rulesOut: /\b(?:only (?:feed|source|input)\b[^.!?;\n]{0,60}\bsilent|no (?:live )?audio (?:or|and no) transcript|only (?:a )?silent (?:video|feed|view))\b/i,
    unless: /\b(?:provide|supply|send|receive|use)\s+(?:a\s+)?(?:separate|live)\s+(?:audio feed|transcript)\b/i,
    ask: ask('How will the captioners hear the speakers or receive a live transcript?'),
  },
  {
    id: 'image-links', title: 'Clickable links in a flat image', decision: 'deliverable',
    needs: 'a format or viewer that supports links',
    want: /\b(?:clickable|(?:tapping|clicking)\b[^.!?;\n]{1,65}\b(?:opens?|links?|take|takes|lead|leads|redirects?))\b/i,
    rulesOut: /\b(?:only (?:as|in|a|allowed|format)\b[^.!?;\n]{0,45}\b(?:png|jpe?g)|(?:png|jpe?g) only)\b/i,
    wantVeto: /\b(?:website|site|app|storefront|online shop)\b/i,
    unless: /\b(?:image map|interactive (?:viewer|pdf)|on (?:our|the|my) (?:web)?site|html overlay)\b/i,
    ask: ask('Can we supply a linked PDF or web page alongside the image?'),
  },
  {
    id: 'price-allocation', title: 'Required costs exceed the price cap', decision: 'budget',
    needs: 'room for both amounts in the total price',
    want: ALLOCATION, rulesOut: CAP,
    pairVeto: (request, ceiling) => !exceedsCap(request, ceiling),
    ask: ask('Which amount can change so both costs fit the total price?'),
  },
  {
    id: 'measurement-scale', title: 'Real dimensions without a scale', decision: 'features',
    needs: 'a known dimension or calibrated image',
    want: /\b(?:real(?:[ -]world)?|exact|actual|physical)\s+(?:width|height|length|dimensions?|size|measurements?)\b/i,
    rulesOut: /\b(?:no|without)\s+(?:a\s+|any\s+)?(?:reference (?:object|point|scale)|scale|known dimension)\b/i,
    wantVeto: /\b(?:pixels?|px)\b/i,
    pairVeto: (_a, _b, text) => !/\b(?:one|single)\s+(?:\w+\s+){0,2}(?:photo(?:graph)?|image|picture)\b/i.test(text),
    unless: /\b(?:include|provide|supply|use|take)\s+(?:a\s+)?(?:ruler|tape measure|calibrated camera|depth sensor)\b/i,
    ask: ask('Can customers include a ruler in the photo or supply one measured dimension?'),
  },
  {
    id: 'courier-delay', title: 'Same-day arrival with next-day shipping', decision: 'deadline',
    needs: 'a courier that can deliver on the order day',
    want: /\b(?:same[ -]day delivery|(?:in hand|arrive|delivered|receive)\b[^.!?;\n]{0,28}\bsame (?:day|evening|night))\b/i,
    rulesOut: /\b(?:courier|carrier|shipping)\b[^.!?;\n]{0,45}\b(?:earliest delivery|no earlier than|only delivers|delivers only)\b[^.!?;\n]{0,20}\b(?:next[ -]day|day after (?:pickup|dispatch))\b/i,
    unless: /\b(?:alternative|another|local|second) (?:courier|rider|delivery service)\b/i,
    ask: ask('Can we use a faster courier or promise next-day arrival?'),
  },
  {
    id: 'recording-slot', title: 'Recordings longer than the slot', decision: 'deliverable',
    needs: 'enough airtime to play the complete recordings in sequence',
    want: /\b(?:use|play|run|include)\b[^.!?;\n]{0,50}\b(?:recordings|clips|tracks|voiceovers|segments)\b/i,
    rulesOut: SLOT,
    pairVeto: (_want, _out, text) => !overflowsSlot(text),
    ask: ask('Can we book a longer slot or shorten one of the recordings?'),
  },
  {
    id: 'text-layer', title: 'Selectable text in an image-only archive', decision: 'features',
    needs: 'machine-readable text',
    want: /\b(?:selectable text|(?:select and )?copy\b[^.!?;\n]{0,55}\bas text)\b/i,
    rulesOut: /\b(?:no|without|rules? out|forbids?|bans?)\s+(?:a |any )?(?:machine[ -]readable )?(?:text layer|transcription)\b/i,
    ask: ask('Can we add a text layer for copying or keep the pages image-only?'),
  },
  {
    id: 'display-input', title: 'Typing on a display-only screen', decision: 'features',
    needs: 'a way for guests to enter information',
    want: /\b(?:enter|type|input|key in)\b[^.!?;\n]{0,65}\b(?:on|into)\s+(?:the|that|this|our|a)\s+(?:screen|display|monitor|tv)\b/i,
    rulesOut: /\b(?:display[ -]only|(?:no|without) (?:touch or other )?input devices?)\b/i,
    wantVeto: /\bscreen of (?:their |a |the )?(?:mobile )?(?:phone|tablet|device)\b/i,
    unless: /\b(?:external|separate|usb|wireless)\s+(?:keyboard|keypad|remote)\b/i,
    ask: ask('Can we provide a keypad or let guests enter their details on a phone?'),
  },
  {
    id: 'unit-budget', title: 'Per-item price times the count exceeds the total', decision: 'budget',
    needs: 'a total that covers every item at the quoted rate',
    want: new RegExp(WORK_COUNT, 'i'), rulesOut: TOTAL_BUDGET,
    pairVeto: (want, out, text) => !unitOverrun(want, out, text),
    ask: ask('At that rate the items cost more than the total. Should we cut the count, change the rate or raise the budget?'),
  },
];
