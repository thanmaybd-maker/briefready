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
      /(?:real[ -]?time|live)\s+(?:\w+\s+){0,2}?(?:inventory|stock(?:\s+(?:levels?|counts?|quantities))?)/,
      /(?:stock|inventory|quantity|(?:number of|how many)\s+\w+\s+(?:left|remaining))[^.;!?]{0,60}?(?:instantly|in real time|immediately|as soon as|after each sale)/,
    ),
    rulesOut: phrases(
      /(?:only|sole)\s+(?:source[^.;!?]{0,12}|a\s+)?(?:nightly|daily|weekly|monthly|end[ -]of[ -]day)\s+(?:stock|inventory)\s+(?:exports?|sheets?|reports?|files?|snapshots?|updates?)/,
      /(?:manual\s+(?:excel|csv|spreadsheet)[^.;!?]{0,36}?(?:once\s+(?:every|a|per)\s+\w+|weekly|nightly|daily))/,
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
    title: 'Repeat purchases without buyer identifiers',
    decision: 'features',
    needs: 'a way to link purchases by the same customer',
    want: phrases(
      /(?:repeat|returning)\s+(?:customers?|buyers?|shoppers?|purchase)\s+(?:rate|percentage|count|share)/,
      /(?:percentage|share|number|how many)\s+(?:of\s+)?(?:shoppers|buyers|customers)\s+(?:who\s+)?(?:came back|returned|bought again|made a second purchase)/,
      /(?:customer|buyer)\s+retention\s+rate/,
      /(?:count|number of|how many|percentage of|share of)\s+(?:shoppers|buyers|customers|people)\s+(?:who\s+)?(?:bought|purchased|ordered|placed orders|shopped)(?:\s+\w+){0,4}\s+(?:more than once|(?:at least )?twice|multiple times)/,
    ),
    rulesOut: phrases(
      /(?:nothing|no way to|cannot|can['’]?t|unable to)\s+(?:link|connect|tie|match)(?:s|ing)?\s+(?:the |those |these )?(?:purchases|orders|transactions|bills|receipts|sales)\s+(?:to|with)\s+(?:a |an |individual |each |the )?(?:person|buyer|customer|shopper|individual)s?/,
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
      /(?:full text|entire (?:articles?|reports?|documents?|posts?)|(?:alumni|member|user|student|doctor)?\s*(?:profiles?|directory|listings?))[^.;!?]{0,60}?(?:indexed|searchable)\s+(?:by|on|in)\s+(?:google|bing|public search engines?)/,
    ),
    rulesOut: phrases(
      /(?:articles?|reports?|documents?|contents?|pages?|posts?|profiles?|directory|listings?)[^.;!?]{0,42}?(?:hidden\s+)?(?:behind|requires?)\s+(?:a\s+)?(?:verified\s+)?(?:staff |member |members?[ -]only |user |private )?login/,
      /(?:staff|members?)[ -]only\s+(?:articles?|reports?|documents?|contents?|pages?|posts?|profiles?|directory|listings?)/,
    ),
    unless: phrases(/(?:public|indexable)\s+(?:full[ -]text\s+)?(?:copies|versions?)/, /(?:allow|grant)\s+(?:googlebot|search engines?|crawlers?)\s+access/),
    pairVeto: differentSubjects(/\b(article|report|document|post|page|profile|directory|listing)s?\b/i),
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
  {
    id: 'publish-permission',
    title: 'Direct publishing with a restricted role',
    decision: 'features',
    needs: 'permission for the person doing the work to publish',
    want: phrases(
      /publish\s+(?:[\w-]+\s+){0,5}(?:pages?|listings?|posts?|articles?|content|site|website|products?)(?:\s+\w+){0,4}\s+yourself/,
      /(?:put|take|push)\s+(?:[\w-]+\s+){0,5}(?:pages?|listings?|posts?|articles?|content|site|website|products?)\s+live(?:\s+\w+){0,4}\s+yourself/,
      /(?:you (?:must|should|need to)|please|can you)\s+(?:directly\s+)?publish\s+(?:the |our |these )?(?:[\w-]+ ){0,2}(?:pages?|listings?|posts?|articles?|content|site|website|products?)/,
    ),
    rulesOut: phrases(
      /only\s+(?:(?:the|an?|our|my)\s+)?(?:(?:store|site|shop|account|website)\s+)?(?:owners?|admins?|administrators?)\s+(?:can|may|are allowed to|is allowed to)\s+publish/,
      /(?:publishing|publish)\s+(?:rights|access|permissions?)\s+(?:are|is)\s+(?:limited|restricted)\s+to\s+(?:the |our )?(?:owners?|admins?|administrators?)/,
    ),
    unless: phrases(/(?:grant|give)\s+you\s+(?:admin|publishing|publish)\s+(?:access|rights|permissions?)/, /(?:owner|admin|administrator)\s+will\s+publish/),
    ask: clarify('Can you grant publishing access, or should I prepare a draft for the authorised person to publish?'),
  },
  {
    id: 'live-service',
    title: 'Live updates from a disconnected service',
    decision: 'integrations',
    needs: 'a connection to the service while updates are running',
    want: phrases(
      /(?:pull|fetch|refresh|load|retrieve|show|display)\s+(?:the\s+)?(?:latest|current|live|real[ -]?time)\s+(?:[\w-]+\s+){1,5}from\s+(?:an? |our |the |your )?(?:cloud|online|remote|external)\s+[\w-]+/,
      /(?:poll|query|check)\s+(?:an? |our |the |your )?(?:cloud|online|remote|external)\s+(?:api|server|service|system)\s+every\s+(?:\w+\s+)?(?:seconds?|minutes?|hours?)/,
    ),
    rulesOut: phrases(
      /(?:disconnected|isolated|cut off)\s+from\s+(?:the |all |any )?(?:networks?|internet)/,
      /(?:no|without)\s+(?:network|internet)\s+(?:access|connections?|connectivity)/,
      /(?:must|should|has to)\s+(?:remain|stay|be)\s+(?:completely\s+)?offline/,
    ),
    unless: phrases(/(?:allow|permit)\s+(?:a |one )?(?:network |restricted )?connection to/, /(?:when|while|once)\s+(?:back\s+)?online/, /(?:last|latest)\s+(?:cached|downloaded|saved)\s+(?:copy|value|data)/),
    ask: clarify('Can the screen connect to that service, or should it show the last saved value while offline?'),
  },
  {
    id: 'ad-rights',
    title: 'Advertising use outside the stated licence',
    decision: 'assets',
    needs: 'permission to use the asset in advertising',
    want: phrases(
      /(?:songs?|tracks?|music|jingles?|photos?|images?|illustrations?|footage|clips?|artwork|logos?|fonts?)[^.;!?]{0,46}?\b(?:paid|sponsored|commercial)\s+(?:[\w-]+\s+){0,2}(?:ads?|adverts?|advertisements?|campaigns?|videos?|posts?|reels?)/,
    ),
    // A missing or unverified licence is not evidence of a restricted one.
    rulesOut: phrases(
      /(?:licen[cs]e|permission|rights)\s+(?:only (?:covers?|allows?)|(?:is |are )?limited to)\s+(?:personal|non[ -]?commercial|internal|in[ -]?store|private)\s+use/,
      /(?:licen[cs](?:e|ed)|rights|permission)\s+(?:(?:is|are)\s+)?(?:for|covers?|allows?|limited to)\s+(?:personal|non[ -]?commercial|internal|in[ -]?store|private)\s+use\s+only/,
      /only\s+(?:(?:have|got|hold|obtained)\s+)?(?:the\s+)?(?:rights?|permission|a licen[cs]e)\s+to\s+(?:play|show|display|use)\s+(?:it|this|them|the \w+)\s+(?:on (?:the |our )?premises|(?:in|inside|at) (?:our |the |my )?(?:shops?|stores?|offices?|venues?|branches?))/,
      /(?:licen[cs]e|agreement|contract)\s+(?:explicitly\s+)?(?:excludes?|prohibits?|forbids?|does not (?:allow|cover))\s+(?:paid |commercial )?(?:ads?|advertising|commercial use)/,
    ),
    pairVeto: differentSubjects(/\b(song|track|jingle|music|photo|image|illustration|clip|footage|artwork|logo|font)s?\b/i),
    unless: phrases(/(?:have|obtained|secured|grant)\s+(?:the\s+)?(?:advertising|commercial)\s+rights/, /(?:cleared|licensed)\s+for\s+(?:paid |commercial )?advertising/),
    ask: clarify('Can you obtain permission for advertising, or should we use a different asset?'),
  },
  {
    id: 'local-edits',
    title: 'Automatic sync of browser-only edits',
    decision: 'features',
    needs: 'a way to send edits from one device to another',
    want: phrases(
      /(?:auto[ -]?sync|automatically sync|sync)\s+(?:[\w-]+\s+){0,3}(?:edits|changes|updates)\s+(?:between|across|to)\s+(?:my |your |their |all |other )?(?:devices|browsers|computers)/,
      /(?:appear|show up|update|sync)\s+automatically\s+(?:when|once|after)\s+(?:I|they|we|users?)\s+(?:sign|log)\s+in\s+(?:on|from)\s+(?:my|their|another|a different)\s+(?:phone|tablet|laptop|computer|device)/,
    ),
    rulesOut: phrases(
      /(?:edits?|changes?|updates?)\s+(?:must|should|can)\s+never\s+leave\s+(?:the |its )?(?:original |same )?(?:device|browser|computer)/,
      /(?:edits?|changes?|updates?)\s+(?:must|should|have to)\s+(?:remain|stay|be kept)\s+(?:only|entirely|exclusively)\s+(?:inside|in|on)\s+(?:the |its |each )?(?:original |same )?(?:device|browser|computer)/,
    ),
    unless: phrases(/(?:encrypted|account|cloud)\s+sync\s+(?:is\s+)?(?:allowed|permitted)/, /(?:save|store)\s+(?:the |each )?(?:changes?|edits?)\s+(?:in|on)\s+(?:the |their )?account/),
    pairVeto: (_want, _limit, text) => /\b(?:only use (?:one|a single)|same|single)\s+(?:device|phone|computer)\b/i.test(text),
    ask: clarify('Can we sync edits through an account, or should each browser keep its own version?'),
  },
  {
    id: 'visitor-contact',
    title: 'Personal follow-ups from anonymous totals',
    decision: 'features',
    needs: 'a way to match each visitor to a contact address or number',
    want: phrases(
      /(?:email|text|message|send|contact)\s+(?:[\w-]+\s+){0,6}(?:(?:each|every|all)\s+(?:visitors?|customers?|shoppers?|buyers?|users?)|everyone|those|people)\s+who\s+(?:abandoned|left (?:an? |their |the )?(?:items?|cart|basket|checkout|site|shop|store)|visited|browsed|viewed|dropped out|started)/,
      /(?:abandoned|unfinished)\s+(?:cart|basket|checkout)\s+(?:emails?|reminders?|messages?)\s+(?:for|to)\s+(?:last|previous|past|earlier)/,
    ),
    rulesOut: phrases(
      /(?:only|just)\s+(?:(?:records?|data|information|statistics?|figures?)\b[^.;!?]{0,38}?\s+)?(?:an?\s+)?(?:anonymous|aggregated?)\s+(?:(?:daily|weekly|monthly|visit|visitor|traffic|checkout)\s+){0,2}(?:counts?|totals?|numbers?)/,
      /no\s+(?:visitor|shopper|customer)\s+(?:contact details|email addresses|phone numbers|contact information)/,
    ),
    unless: phrases(/(?:opt[ -]?in|consented|verified)\s+(?:contact|mailing|email|phone)\s+list/, /(?:collect|request)\s+(?:their |customer )?(?:email addresses|phone numbers)\s+at checkout/),
    ask: clarify('Do we have contact details for those visitors, or should reminders start with future visits?'),
  },
];
