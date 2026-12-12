import type { DependencyRule } from './dependencies';

// Match the requirement and the constraint independently. Keep phrase gaps bounded
// within a sentence, and let the main matcher handle attribution, phase and evidence.
function phrases(...forms: RegExp[]): RegExp {
  return new RegExp('\\b(?:' + forms.map(form => form.source).join('|') + ')\\b', 'i');
}

function clarify(question: string): DependencyRule['ask'] {
  return (want, limit) => 'You wrote "' + want + '" and "' + limit + '". ' + question;
}

// An explicitly named constraint on one system or type of content should
// not veto a feature requested for a different one.
function differentSubjects(subject: RegExp) {
  return (want: string, limit: string) => {
    const target = want.match(subject)?.[1];
    const source = limit.match(subject)?.[1];
    return !!(target && source && target.toLowerCase() !== source.toLowerCase());
  };
}

function marketingOnly(_want: string, limit: string) {
  return /\bfor\s+(?:advertising|ads|tracking|marketing|analytics)\b/i.test(limit);
}

export const DATA_DEPENDENCIES: DependencyRule[] = [
  {
    id: 'inventory-feed',
    title: 'Live inventory from periodic snapshots',
    decision: 'integrations',
    needs: 'a stock update for each sale',
    want: phrases(
      /(?:real[ -]?time|live)\s+(?:inventory|stock(?:\s+(?:levels?|counts?))?)/,
      /(?:stock|inventory|quantity|(?:number of|how many)\s+\w+\s+(?:left|remaining))[^.;!?]{0,60}?(?:instantly|in real time|immediately|as soon as|after each sale)/,
    ),
    rulesOut: phrases(
      /(?:only|sole)\s+(?:source[^.;!?]{0,12}|a\s+)?(?:nightly|daily|weekly|monthly|end[ -]of[ -]day)\s+(?:stock|inventory)\s+(?:exports?|sheets?|reports?|files?|snapshots?|updates?)/,
      /(?:stock|inventory)[^.;!?]{0,24}?(?:only|just)\s+(?:once\s+(?:a|per)\s+(?:day|week|month)|daily|weekly|nightly)/,
      /(?:bas|sirf)\s+(?:raat|subah|shaam)\s+(?:ko|mein)\s+(?:ek\s+)?(?:stock|inventory)\s+(?:sheet|report|file|update)/,
    ),
    unless: phrases(/(?:live|real[ -]?time)\s+(?:inventory|stock|sales?)\s+(?:feed|api|webhook)/, /point[ -]of[ -]sale\s+(?:integration|sync)/),
    wantVeto: /\bstock\s+(?:photos?|images?|footage|videos?|photography)\b/i,
    ask: clarify('Can the till send each sale, or should we show the last stock count with its date?'),
  },
  {
    id: 'draft-transfer',
    title: 'Cross-device drafts with device-only storage',
    decision: 'features',
    needs: 'a way to move the unfinished form between devices',
    want: phrases(
      /(?:resume|continue|carry on|pick up|finish)[^.;!?]{0,48}?(?:draft|form|application|answers?)[^.;!?]{0,24}?(?:another|different|second|other)\s+(?:device|computer|phone|laptop)/,
      /(?:start|begin)[^.;!?]{0,32}?(?:pc|computer|laptop|desktop)[^.;!?]{0,16}?(?:resume|finish|continue|carry on)[^.;!?]{0,55}?(?:phone|tablet|mobile)/,
      /(?:sync|share)[^.;!?]{0,30}?drafts?\s+(?:across|between)\s+devices/,
    ),
    rulesOut: phrases(
      /(?:drafts?|unfinished (?:answers|forms)|form data)[^.;!?]{0,28}?(?:stay|remain|stored|saved|kept)\s+(?:(?:exclusively|only)\s+on\s+(?:the\s+)?(?:\w+ )?device|on\s+(?:the\s+)?(?:original|same|first)\s+device only)/,
      /(?:drafts?|form data)\s+(?:must|can)\s+never\s+leave\s+(?:the\s+)?device/,
    ),
    unless: phrases(/encrypted\s+(?:draft\s+)?(?:export|transfer|handoff)/, /(?:transfer|export|download)\s+(?:the |a |their )?draft\s+(?:file|as|to)/),
    ask: clarify('Can users transfer an encrypted file, or must they finish on the same device?'),
  },
  {
    id: 'repeat-customers',
    title: 'Repeat purchases from sales totals alone',
    decision: 'features',
    needs: 'a way to link purchases by the same customer',
    want: phrases(
      /(?:repeat|returning)\s+(?:customers?|buyers?|shoppers?|purchase)\s+(?:rate|percentage|count|share)/,
      /(?:percentage|share|number|how many)\s+(?:of\s+)?(?:shoppers|buyers|customers)\s+(?:who\s+)?(?:came back|returned|bought again|made a second purchase)/,
      /(?:customer|buyer)\s+retention\s+rate/,
    ),
    rulesOut: phrases(
      /(?:only|just)\s+(?:aggregated?|monthly|weekly|annual|daily)\s+(?:(?:sales|revenue)\s+)?totals?/,
      /(?:all we have|only|limited to)[^.;!?]{0,38}?(?:total\s+(?:revenue|sales)\s+figure|sales totals?)/,
      /no\s+(?:underlying\s+)?(?:bills?\s+or\s+)?(?:customer|buyer|transaction)[ -](?:records?|histories|data|ids?)(?!\s+(?:breaches|leaks|loss|issues|errors|problems))/,
    ),
    unless: phrases(/(?:anonymi[sz]ed|per[ -]customer|individual)\s+purchase\s+histor(?:y|ies)/, /(?:stable|persistent|unique)\s+(?:buyer|customer)\s+(?:ids?|codes?|identifiers?)/),
    pairVeto: (_want, limit) => /\b(?:last|previous|prior|past)\s+(?:year|quarter|month|week)\b/i.test(limit),
    ask: clarify('Can we link purchases by an anonymous customer ID, or should we chart total sales instead?'),
  },
  {
    id: 'automatic-debits',
    title: 'Automatic charges with per-payment approval',
    decision: 'integrations',
    needs: 'permission to collect payments without a fresh approval each time',
    want: phrases(
      /(?:debit(?:ed)?|charge[ds]?)\s+(?:(?:members?|customers?|parents?|users?|accounts?|fees?)\s+)?automatically/,
      /(?:automatically\s+|auto[ -]?)(?:debit|charge)\s+(?:members?|customers?|parents?|users?|accounts?|fees?)/,
      /(?:automatic|recurring)\s+(?:debits?|charges?|collections?)/,
    ),
    rulesOut: phrases(
      /(?:every|each)\s+(?:payment|transfer|debit|charge)[^.;!?]{0,30}?(?:manual approval|approved\s+(?:manually|individually)|approved by (?:the )?(?:payer|customer|parent))/,
      /(?:payer|parent|customer|member|user)s?[^.;!?]{0,24}?(?:approves?|authori[sz]es?|initiates?)\s+(?:individually|(?:each|every)\s+(?:payment|transfer|debit|charge))/,
      /(?:only|just)\s+(?:manual|payer[ -]initiated)\s+(?:payments?|transfers?)/,
    ),
    unless: phrases(/(?:recurring|standing|autopay|direct debit|upi)\s+mandates?/, /standing\s+(?:instructions?|orders?)\s+(?:are\s+)?allowed/),
    pairVeto: (_want, limit) => /\b(?:no|without|not require)\s+(?:manual|any\s+manual) approval\b/i.test(limit),
    ask: clarify('Can members authorise recurring payments once, or should we send reminders for manual transfers?'),
  },
  {
    id: 'offline-booking',
    title: 'Double-booking guarantee across isolated counters',
    decision: 'features',
    needs: 'shared availability or separate allocations',
    want: phrases(
      /(?:prevent|avoid|stop|guarantee no)\s+double[ -]?bookings?/,
      /(?:same|each)\s+(?:seat|slot|ticket|room|table)[^.;!?]{0,20}?(?:never|cannot|can['’]?t|not)\s+(?:be\s+)?(?:sold|booked|reserved)\s+twice/,
    ),
    rulesOut: phrases(
      /no\s+(?:communication|connection|sync|network)\s+between\s+(?:the\s+)?(?:counters|desks|branches|devices|tills|terminals)/,
      /(?:desks|counters|terminals|devices|tills|branches)\s+(?:cannot|can['’]?t|never|do not)\s+(?:communicate|sync|connect)/,
      /(?:counters|terminals|desks|tills|branches)\s+(?:must\s+)?(?:operate|work)\s+(?:independently\s+)?offline/,
    ),
    unless: phrases(/(?:share|use|on)\s+(?:a |the )?(?:local network|lan)/, /(?:separate|dedicated|non[ -]overlapping)\s+(?:seat|slot|room|ticket)\s+(?:blocks|ranges|allocations)/, /(?:split|divide)\s+(?:the\s+)?(?:seats|tickets|rooms|slots)\s+between/),
    ask: clarify('Can counters share live availability, or should we reserve a separate block for each one?'),
  },
  {
    id: 'suppression-list',
    title: 'Opt-outs after deleting recipient records',
    decision: 'features',
    needs: 'a record of earlier opt-outs',
    want: phrases(
      /(?:remember|honou?r|preserve|retain)\s+(?:all\s+)?(?:unsubscribes?|opt[ -]?outs?)/,
      /(?:opts? out|unsubscribes?)[^.;!?]{0,35}?(?:stay off|never receive|never get|excluded from)[^.;!?]{0,20}?(?:mailings?|emails?|campaigns?|lists?)/,
    ),
    rulesOut: phrases(
      /(?:delete|erase|purge|remove)\s+(?:all|every)\s+(?:subscriber|recipient|preference|mailing|email)(?:\s+and\s+\w+)?\s+(?:data|records?|lists?|address(?:es)?|preferences)/,
      /no\s+(?:opt[ -]?out|suppression|unsubscribe)\s+(?:list|records?|data)\s+(?:may|can|must)\s+be\s+(?:stored|kept|retained)/,
    ),
    unless: phrases(/(?:except|excluding|apart from)\s+(?:all |the )?(?:opt[ -]?outs?|unsubscribes?|suppression list)/, /(?:hashed|separate|external|permanent)\s+(?:suppression|opt[ -]?out|unsubscribe)\s+(?:list|register)/),
    ask: clarify('May we keep a suppression list, or will you supply a list already filtered for opt-outs?'),
  },
  {
    id: 'nearest-branch',
    title: 'Nearest branch without a starting location',
    decision: 'features',
    needs: 'a location to measure from',
    want: phrases(
      /(?:automatically|auto[ -]?)\s*(?:show|select|choose|highlight|find|suggest|pick|display)\s+(?:the\s+)?(?:nearest|closest)\s+(?:shop|branch|store|office|outlet|centre|center)/,
      /(?:branch|shop|office|store|outlet|centre|center)\s+(?:nearest|closest)\s+to\s+(?:the\s+)?(?:visitor|user|customer|their|my|your|me)/,
    ),
    rulesOut: phrases(
      /(?:cannot|can['’]?t|don['’]?t|do not|never|must not|won['’]?t allow|will not allow)[^.;!?]{0,34}?(?:infer|obtain|collect|use|request|access|detect)[^.;!?]{0,28}?(?:location|position|coordinates)/,
      /(?:no|without)\s+(?:visitor |user |customer )?(?:location data|geolocation|location access)/,
    ),
    unless: phrases(/(?:enter|type|provide|ask for|use)\s+(?:(?:their|a|the|your)\s+)?(?:post[ -]?code|pin[ -]?code|zip[ -]?code|suburb|town|address)/),
    pairVeto: marketingOnly,
    ask: clarify('Can visitors enter a postcode, or should they choose a branch from a list?'),
  },
  {
    id: 'payment-reference',
    title: 'Matching payments with identical dates and amounts',
    decision: 'integrations',
    needs: 'a way to distinguish transfers with matching dates and amounts',
    allowRequestQuestion: true,
    want: phrases(
      /automatically\s+(?:match|reconcile|assign|link)\s+(?:(?:each|every|a|the)\s+)?(?:payments?|transfers?|deposits?)[^.;!?]{0,34}?(?:invoices?|customers?|orders?|accounts?)/,
      /automatically\s+(?:mark|identify|determine|tell)\s+(?:exactly\s+)?which[^.;!?]{0,34}?(?:invoice|order)\s+(?:was|has been|is)\s+paid/,
    ),
    rulesOut: phrases(/(?:only|just)\s+(?:the\s+)?(?:date and amount|amount and date|amounts and dates|dates and amounts)/),
    // Dates and amounts may already be unique. Require evidence of collisions.
    pairVeto: (_want, _out, text) => !/\b(?:same|identical|matching|equal)\s+(?:\w+ ){0,2}(?:amounts?|fees?|rentals?|rent|payments?)[^.;!?]{0,42}?\b(?:same (?:day|date)|daily)\b/i.test(text),
    unless: phrases(/(?:unique|distinct)\s+(?:(?:payment|transfer|invoice|transaction)\s+)?(?:references?|ids?|numbers?|codes?)/),
    ask: clarify('Can each payment carry an invoice reference, or should we flag ambiguous matches for review?'),
  },
  {
    id: 'attendance-proof',
    title: 'Attendance certificates from registrations alone',
    decision: 'features',
    needs: 'a record of who attended',
    want: phrases(
      /certificates?\s+(?:only\s+)?(?:for|to)\s+(?:(?:exactly|only|those|the)\s+){0,3}(?:people|registrants|participants|members|students|guests|those)\s+who\s+(?:attended|came|were (?:physically )?present|showed up)/,
      /certificates?\s+(?:only to|for actual)\s+(?:the\s+)?attendees/,
    ),
    rulesOut: phrases(
      /(?:no|without)\s+(?:attendance (?:tracking|records?|data|list|register)|check[ -]?ins?)/,
      /(?:won['’]?t|will not|cannot|no one|nobody|no system)[^.;!?]{0,36}?(?:record|track|log|check)(?:ing|s)?\s+(?:attendance|who (?:actually )?(?:comes|came|attends|attended|shows up))/,
      /(?:only|just)\s+(?:a\s+|the\s+)?(?:registration|sign[ -]?up)\s+list/,
    ),
    unless: phrases(/(?:scan|use)\s+(?:attendance|check[ -]?in)\s+(?:qr )?codes?/, /(?:take|record|track)\s+attendance\s+(?:manually|at the door)/),
    pairVeto: (_want, limit) => /\b(?:in advance|before(?:hand|\s+the\s+event)|yet)\b/i.test(limit),
    ask: clarify('Can we record check-ins, or should every registrant get a certificate?'),
  },
  {
    id: 'remote-alerts',
    title: 'Immediate remote alerts during outages',
    decision: 'integrations',
    needs: 'a working link to deliver the alert',
    want: phrases(
      /(?:instant|immediate|real[ -]?time)\s+(?:sms|email|push|remote|whatsapp|text)\s+(?:alerts?|notifications?|messages?)/,
      /(?:get|send|receive|deliver)\s+(?:a |an |me |us |the ){0,2}(?:message|notification|sms|text|email|alert)[^.;!?]{0,30}?(?:immediately|instantly|within (?:a|one|\d+) (?:minutes?|seconds?))/,
    ),
    rulesOut: phrases(
      /(?:no|without|cut off from)\s+(?:outside|external|outbound|outgoing)\s+(?:communication|connectivity|(?:data|network|radio) links?|connection|network)/,
      /(?:no|neither)\s+(?:mobile|cellular)\s+(?:signal|coverage|network|service)\s+(?:or|nor|and no)\s+(?:internet|wifi|wi-fi)/,
    ),
    unless: phrases(/(?:satellite|backup radio|emergency radio)\s+(?:link|connection|transmitter|uplink)/),
    pairVeto: marketingOnly,
    ask: clarify('Can we add a backup link, or should alerts queue until communication returns?'),
  },
  {
    id: 'private-indexing',
    title: 'Public search for login-only content',
    decision: 'features',
    needs: 'permission for a public search engine to read the content',
    want: phrases(
      /(?:google|bing|public search engines?)[^.;!?]{0,28}?index\s+(?:the\s+)?(?:full text|entire (?:articles?|reports?|documents?|posts?))/,
      /(?:full text|entire (?:articles?|reports?|documents?|posts?))[^.;!?]{0,60}?(?:indexed|searchable)\s+(?:by|on|in)\s+(?:google|bing|public search engines?)/,
    ),
    rulesOut: phrases(
      /(?:articles?|reports?|documents?|contents?|pages?|posts?)[^.;!?]{0,34}?(?:behind|requires?)\s+(?:a\s+)?(?:staff |member |user |private )?login/,
      /(?:staff|members?)[ -]only\s+(?:articles?|reports?|documents?|contents?|pages?|posts?)/,
    ),
    unless: phrases(/(?:public|indexable)\s+(?:full[ -]text\s+)?(?:copies|versions?)/, /(?:allow|grant)\s+(?:googlebot|search engines?|crawlers?)\s+access/),
    pairVeto: differentSubjects(/\b(article|report|document|post|page)s?\b/i),
    ask: clarify('May search engines read the full text, or should they index only a public summary?'),
  },
  {
    id: 'write-access',
    title: 'Automatic changes through read-only access',
    decision: 'integrations',
    needs: 'permission to write changes to the external system',
    want: phrases(
      /automatically\s+(?:update|change|write|set|sync)\s+(?:the\s+)?(?:\w+\s+){0,2}(?:status|records?|levels?|quantities|inventory)\s+(?:in|to|on)\s+(?:the |our |my )?(?:erp|crm|warehouse|inventory system|database)/,
      /status\s+in\s+(?:our |the )?(?:warehouse|inventory|crm|erp)(?: system)?\s+(?:should|must|will)\s+(?:switch|change|update)[^.;!?]{0,42}?(?:automatically|immediately|instantly)/,
    ),
    rulesOut: phrases(
      /(?:api|erp|crm|database|integration|system|access)\s+(?:is |allows |provides )?(?:strictly )?read[ -]only/,
      /(?:only gives?|only allows?|only grants?)[^.;!?]{0,32}?read access/,
      /(?:no|without)\s+write\s+(?:access|permissions?|rights)/,
    ),
    pairVeto: differentSubjects(/\b(erp|crm|warehouse)\b/i),
    unless: phrases(/(?:separate |another )?(?:write|writable|read[ -]write)\s+(?:api|endpoint|integration)/),
    ask: clarify('Can we get write access, or should staff receive a change request?'),
  },
  {
    id: 'unique-vote',
    title: 'One vote each without a way to distinguish voters',
    decision: 'features',
    needs: 'a unique voting credential for each person',
    want: phrases(/(?:one|1|single)\s+(?:vote|ballot)\s+(?:per|for each)\s+(?:person|resident|member|voter|participant|student|individual)/),
    rulesOut: phrases(
      /no\s+way\s+to\s+(?:identify|distinguish|tell apart)\s+(?:one\s+)?(?:voters?|residents?|members?|participants?|students?|people)/,
      /(?:cannot|must not|never)\s+(?:identify|distinguish)\s+(?:individual\s+)?(?:voters|participants|members)/,
      /(?:no|without)\s+(?:voter\s+)?(?:identity checks?|identifiers?)\s+(?:or|and no)\s+(?:codes?|tokens?)/,
    ),
    unless: phrases(/(?:single[ -]use|one[ -]time|unique)\s+(?:(?:voting|voter|ballot)\s+)?(?:codes?|tokens?|links?)/),
    ask: clarify('Can each voter get a single-use anonymous code, or should we allow repeat votes?'),
  },
  {
    id: 'offline-stream',
    title: 'Web streaming without a connection',
    decision: 'features',
    needs: 'network access to retrieve the media',
    want: phrases(/stream(?:ing)?\s+(?:(?:the|a|full|live|training|recorded|guided|our|entire)\s+){0,4}(?:videos?|podcasts?|music|audio|films?|lectures?)(?:\s+\w+){0,2}\s+from\s+(?:our |the |a )?(?:website|site|internet|cloud|youtube|vimeo)/),
    rulesOut: phrases(/(?:no|without)\s+(?:internet|network)\s+(?:access|coverage|connectivity|connection|service)/, /(?:venue|site|building|location)\s+is\s+(?:completely\s+)?offline/),
    unless: phrases(/(?:preload|pre[ -]?download|cache|pre[ -]?install)\s+(?:the |all )?(?:videos?|audio|files?|content|media|tour)/, /(?:download|save)\s+(?:the |all )?(?:videos?|audio|files?|content|media|tour)\s+(?:in advance|before)/),
    pairVeto: (_want, limit) => /\b(?:after hours|outside (?:office|business|working) hours|overnight)\b/i.test(limit),
    ask: clarify('Can visitors download the media before arrival, or will there be a connection on site?'),
  },
];
