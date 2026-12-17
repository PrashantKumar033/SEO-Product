export const statusLabels: Record<string, string> = {
  completed: 'Ready', partial: 'Some checks unavailable', queued: 'Waiting to start', running: 'Checking your website', failed: 'Could not finish', cancelled: 'Stopped', skipped: 'Not included',
  high: 'Fix first', medium: 'Review soon', low: 'Improvement', info: 'Suggestion'
};
export function statusLabel(status: string) { return statusLabels[status] ?? status; }
export type Finding = { severity: string; code: string; url: string; detail: string; fix: string;category?:string };
const descriptions: Record<string, { title: string; why: string; action?: string }> = {
  'mixed-content-review':{title:'Review insecure resource references',why:'HTTP resource URLs were found in an HTTPS page source. Browser blocking or automatic upgrades were not tested.'},
  'image-elements-review':{title:'Review the listed images without ALT',why:'Concrete image source references are available so a developer can identify the affected elements.'},
  'image-dimensions-review':{title:'Review image layout dimensions',why:'Some images lack HTML size attributes. CSS may reserve their space; this is not a measured layout-shift failure.'},
  'canonical-count-review':{title:'Review conflicting preferred URLs',why:'More than one canonical declaration was observed.'},
  'canonical-host-review':{title:'Confirm the cross-domain canonical',why:'The declared preferred address is on another host. Its indexing state was not checked.'},
  title: { title: 'Add a page title', why: 'A clear title helps people and search engines understand the page.' },
  description: { title: 'Add a page description', why: 'A short summary can help people decide whether your page answers their question.' },
  h1: { title: 'Add a clear main heading', why: 'Visitors need an obvious title that explains what the page is about.' },
  alt: { title: 'Describe images for screen readers', why: 'Useful image descriptions make your content easier to access.' },
  viewport: { title: 'Make the page work on mobile', why: 'The page is missing the setting that lets it fit a phone screen.' },
  lang: { title: 'Set the page language', why: 'Screen readers use this setting to pronounce your content correctly.' },
  'schema-json': { title: 'Correct the structured data', why: 'Some structured page information could not be read as valid JSON.' },
  https: { title: 'Use a secure website connection', why: 'HTTPS protects the connection between your website and its visitors.' },
  canonical: { title: 'Correct the preferred page URL', why: 'The page points to an invalid preferred URL.' },
  'duplicate-title': { title: 'Give each page a different title', why: 'Different pages in this sample share the same title.' },
  'duplicate-description': { title: 'Write a description for each page', why: 'Different pages in this sample share the same description.' },
  'broken-link': { title: 'Repair the broken links', why: 'A link on a checked page led to a missing page.' },
  hsts: { title: 'Keep visitors on a secure connection', why: 'The checked pages do not tell browsers to keep using HTTPS.', action: 'Ask your website developer to review HTTPS coverage and add an appropriate Strict-Transport-Security header.' },
  nosniff: { title: 'Add browser file-type protection', why: 'The checked pages are missing a browser protection setting.', action: 'Ask your website developer to serve correct file types and add X-Content-Type-Options: nosniff.' },
  'heading-review': { title: 'Make the main heading easy to identify', why: 'More than one main heading was found. Review whether the page has one clear visual title.' },
  'heading-order-review': { title: 'Review the heading order', why: 'Some headings skip a level. A clear outline makes pages easier to navigate.' },
  'title-length-review': { title: 'Review long page titles', why: 'Some titles may be shortened in search results. This is a suggestion, not a failed check.' },
  'description-length-review': { title: 'Review long page descriptions', why: 'Some descriptions may be shortened in search results. This is a suggestion, not a failed check.' },
  'structured-data-review': { title: 'Consider relevant structured data', why: 'No JSON-LD was found. Add it only if a suitable type describes your content.' },
  'canonical-review': { title: 'Review the preferred page address', why: 'An explicit preferred URL was not found. It may be useful when similar pages have several addresses.' },
  'noindex-review': { title: 'Confirm whether this page should appear in search', why: 'The page asks search engines not to index it. That may be intentional.' }
};
export function groupFindings(issues: Finding[] = []) {
  const groups = new Map<string, { key: string; issue: Finding; title: string; why: string; action: string; pages: string[]; evidence: Finding[] }>();
  for (const issue of issues) {
    const key = `${issue.severity}:${issue.code}`, copy = descriptions[issue.code];
    if (!groups.has(key)) groups.set(key, { key, issue, title: copy?.title ?? issue.detail, why: copy?.why ?? 'This finding comes from the pages checked in this scan.', action: copy?.action ?? issue.fix, pages: [], evidence: [] });
    const group = groups.get(key)!; if (!group.pages.includes(issue.url)) group.pages.push(issue.url); group.evidence.push(issue);
  }
  return [...groups.values()];
}
export function providerHelp(error?: string, code?: string) {
  if (code === 'PAGESPEED_KEY_REQUIRED') return 'A PageSpeed API key has not been added yet. Add it in the server settings and restart the app before running a speed test.';
  if (code === 'AI_OUTPUT_LIMIT') return 'The AI service reached its answer limit. Your measured website findings remain available.';
  if (code === 'HTTP_429' || /quota|rate limit|429/i.test(error ?? '')) return 'The service has reached its request limit. Try again later or ask your administrator to review its quota.';
  if (['HTTP_401', 'HTTP_403'].includes(code ?? '') || /access denied/i.test(error ?? '')) return 'The service could not accept this request. Ask your administrator to check its connection settings.';
  if (code === 'TIMEOUT' || /timed? out|timeout/i.test(error ?? '')) return 'The service took too long to respond. Your website findings are saved; try this optional check later.';
  return 'This optional service is unavailable right now. Your saved website findings are still available.';
}
