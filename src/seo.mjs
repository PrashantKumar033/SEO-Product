const weights = { high: 3, medium: 2, low: 1 };
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export function analyze(crawl) {
  const issues = [], checks = [], titles = new Map(), descriptions = new Map();
  const pages = crawl.pages ?? [], errors = crawl.errors ?? [];
  const bad = new Map(errors.filter(x => [404, 410].includes(x.status)).map(x => [x.url, x.status]));
  const measured = new Set(pages.map(p => p.url));
  function finding(page, code, severity, detail, fix) { const category=['https','hsts','nosniff','mixed-content-review'].includes(code)?'security':code.startsWith('heading')||code==='h1'?'headings':code==='alt'||code.startsWith('image')?'accessibility':code.includes('canonical')||code.includes('noindex')?'indexing':code.includes('link')?'links':code.includes('schema')||code.includes('structured')?'structured-data':'metadata';issues.push({ url: page.url, code, severity, category, detail, fix }); }
  function check(page, code, pass, severity, detail, fix) {
    checks.push({ url: page.url, code, pass: !!pass, weight: weights[severity] });
    if (!pass) finding(page, code, severity, detail, fix);
  }
  function group(map, value, page) { if (clean(value)) { const key = clean(value).toLowerCase(); if (!map.has(key)) map.set(key, []); map.get(key).push(page); } }
  for (const p of pages) { group(titles, p.title, p); group(descriptions, p.description, p); }
  for (const p of pages) {
    const c = (code, pass, severity, detail, fix) => check(p, code, pass, severity, detail, fix);
    const info = (code, detail, fix) => finding(p, code, 'info', detail, fix);
    const title = clean(p.title), description = clean(p.description), headings = (p.headings ?? []).filter(h => clean(h[1]));
    const h1s = headings.filter(h => h[0] === 'h1');
    c('title', !!title, 'high', 'Missing page title', 'Write a unique descriptive title matching the page intent.');
    c('description', !!description, 'medium', 'Missing meta description', 'Write a concise summary of the actual page content.');
    c('h1', h1s.length > 0, 'medium', 'No non-empty H1 found', 'Add a descriptive main heading.');
    c('alt', p.missingAlt === 0, 'medium', `${p.missingAlt} images without alt attribute`, 'Add meaningful alt text or empty alt for decorative images.');
    c('viewport', p.viewport, 'medium', 'Viewport meta tag missing', 'Add a responsive viewport meta tag.');
    c('lang', !!clean(p.lang), 'low', 'HTML language missing', 'Set the correct lang attribute.');
    c('schema-json', p.schemaInvalid === 0, 'medium', 'Invalid JSON-LD syntax', 'Validate JSON-LD syntax separately from rich-result eligibility.');
    c('https', p.url.startsWith('https:'), 'high', 'Page uses HTTP', 'Configure HTTPS with valid TLS.');
    if (p.canonical) {
      let valid = false;
      try { const u = new URL(p.canonical, p.url); valid = ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password; } catch {}
      c('canonical', valid, 'medium', 'Invalid canonical URL', 'Use a valid HTTP(S) canonical URL for the preferred page.');
    } else if ('canonical' in p) info('canonical-review', 'No canonical link observed in HTML', 'Review the preferred URL and duplicate-URL policy. An explicit canonical is optional.');
    if (pages.length > 1 && title) c('duplicate-title', titles.get(title.toLowerCase()).length === 1, 'medium', 'Title repeated across sampled pages', 'Use a page-specific title.');
    if (pages.length > 1 && description) c('duplicate-description', descriptions.get(description.toLowerCase()).length === 1, 'low', 'Meta description repeated across sampled pages', 'Write a summary specific to each page.');
    const broken = [...new Set((p.links ?? []).filter(url => bad.has(url)))];
    if (broken.length || (p.links ?? []).some(url => measured.has(url))) c('broken-link', !broken.length, 'high', `Observed broken internal links: ${broken.map(url => `${url} (HTTP ${bad.get(url)})`).join(', ')}`, 'Update or remove the observed broken links. Unvisited links were not checked.');
    if (/\bnoindex\b/i.test(p.robots ?? '')) info('noindex-review', 'Noindex directive observed; it may be intentional', 'Confirm the intended indexing policy.');
    if (h1s.length > 1) info('heading-review', `${h1s.length} non-empty H1 headings observed`, 'Review the visual heading hierarchy and main page title. Multiple H1s alone do not establish an SEO failure.');
    if (headings.some((h, i) => i > 0 && Number(h[0][1]) > Number(headings[i - 1][0][1]) + 1)) info('heading-order-review', 'Heading levels skip a level in the observed HTML', 'Review the document outline and assistive-technology navigation.');
    if (title.length > 60) info('title-length-review', `Title contains ${title.length} characters`, 'Review clarity and possible display truncation. Google has no fixed title character limit; this advisory does not affect the score.');
    if (description.length > 160) info('description-length-review', `Meta description contains ${description.length} characters`, 'Review concision and possible snippet truncation. Google has no fixed description character limit; this advisory does not affect the score.');
    if (p.schema === 0) info('structured-data-review', 'No JSON-LD blocks observed', 'Consider structured data only when a relevant supported type describes the page. Its absence alone is not an SEO failure.');
    if(p.canonicalCount>1)info('canonical-count-review',`${p.canonicalCount} canonical declarations observed.`, 'Review conflicting canonical declarations. The target was not fetched or verified as indexed.');
    if(p.canonical){try{const canonical=new URL(p.canonical,p.url);p.canonicalEvidence={declared:p.canonical,resolved:canonical.href,sameHost:canonical.hostname===new URL(p.url).hostname,targetChecked:false};if(canonical.hostname!==new URL(p.url).hostname)info('canonical-host-review',`Canonical points to a different host: ${canonical.hostname}`, 'Confirm that the cross-domain canonical is intended. Its target/indexing status was not checked.');}catch{}}
    if(p.mixedContent?.length)info('mixed-content-review',`HTTP resource references on an HTTPS page: ${p.mixedContent.slice(0,10).map(x=>`${x.tag}: ${x.url}`).join('; ')}`, 'Use HTTPS resource URLs where supported. This is HTML-reference evidence; browser blocking/upgrading was not tested.');
    const missingImages=(p.imageDetails??[]).filter(image=>image.alt===null);
    if(missingImages.length)info('image-elements-review',`Images with missing ALT: ${missingImages.slice(0,10).map(x=>x.src||'(no src)').join('; ')}`, 'Review each listed image. Add meaningful ALT text, or empty ALT for decoration. Image URL/dimensions are available in page evidence.');
    if((p.imageDetails??[]).some(x=>!x.width||!x.height))info('image-dimensions-review','Some observed images have no explicit HTML width/height attributes.', 'Review image layout and CSS aspect ratios. Missing attributes alone do not prove a measured layout shift.');
    const headers = p.securityHeaders ?? {};
    if (p.url.startsWith('https:') && typeof headers['strict-transport-security'] === 'boolean') c('hsts', headers['strict-transport-security'], 'low', 'HTTPS response has no Strict-Transport-Security header', 'Review HTTPS coverage before adopting an appropriate HSTS policy.');
    if (typeof headers['x-content-type-options'] === 'boolean') c('nosniff', headers['x-content-type-options'], 'low', 'Response has no X-Content-Type-Options header', 'Serve correct content types and consider X-Content-Type-Options: nosniff.');
  }
  const possible = checks.reduce((sum, c) => sum + c.weight, 0), passedWeight = checks.filter(c => c.pass).reduce((sum, c) => sum + c.weight, 0);
  issues.sort((a, b) => (weights[b.severity] ?? 0) - (weights[a.severity] ?? 0));
  return { ...crawl, issues, checks: checks.length, passed: checks.filter(c => c.pass).length, ruleResults: checks, score: possible ? Math.round(100 * passedWeight / possible) : null, scoringVersion: 'html-v2', scoreMethod: 'Weighted observed HTML and basic response-header checks on sampled pages only. Advisory reviews do not affect this score. PageSpeed, AI visibility, indexing and Google rankings are separate and are not certified by this score.' };
}
