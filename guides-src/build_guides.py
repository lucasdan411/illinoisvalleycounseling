#!/usr/bin/env python3
"""Build /guides/, llms.txt, llms-full.txt, sitemap.xml, robots.txt for illinoisvalleycounseling.com.
Run from repo root: python3 guides-src/build_guides.py   (idempotent)"""
import os, re, json, html, sys
sys.path.insert(0, os.path.dirname(__file__))
from content import GUIDES, SPEED, HOURS
from bs4 import BeautifulSoup

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'website')
SITE = 'https://illinoisvalleycounseling.com'
DATE = '2026-12-03'
DATE_H = 'December 3, 2026'
G = {g['slug']: g for g in GUIDES}

def rd(p): return open(os.path.join(ROOT, p), encoding='utf-8').read()
def wr(p, s):
    full = os.path.join(ROOT, p); os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, 'w', encoding='utf-8').write(s)

# ------------------------------------------------------------ 1. small edits to existing pages
GUIDES_FOOT = '<a href="/guides/">Counseling Guides</a> · '
LEGAL = '<a href="/privacy-policy">Privacy Policy</a> · <a href="/terms">Terms of Use</a>'
MOBILE_OLD = '  <a href="/insurance-fees/">Insurance</a>\n  <div class="theme-toggle-row">'
MOBILE_NEW = '  <a href="/insurance-fees/">Insurance</a>\n  <a href="/guides/">Guides</a>\n  <div class="theme-toggle-row">'
BLOG_GUIDE = {
 'couples-counseling-when-to-go': 'when-couples-counseling-helps',
 'how-do-i-know-if-i-need-therapy': 'how-to-choose-a-counselor',
 'therapy-for-anxiety-ottawa-il': 'how-to-choose-a-counselor',
 'types-of-therapy-explained': 'how-to-choose-a-counselor',
 'what-to-expect-first-therapy-session': 'counseling-costs-and-insurance',
}
changed = []
for dp, dn, fn in os.walk(ROOT):
    for f in fn:
        if not f.endswith('.html'): continue
        rel = os.path.relpath(os.path.join(dp, f), ROOT)
        if rel.startswith('guides/') or rel.startswith('admin/'): continue
        s = o = rd(rel)
        if LEGAL in s and GUIDES_FOOT + LEGAL not in s and '>' + LEGAL in s:
            s = s.replace('>' + LEGAL, '>' + GUIDES_FOOT + LEGAL, 1)
        if MOBILE_OLD in s: s = s.replace(MOBILE_OLD, MOBILE_NEW, 1)
        if rel == 'index.html' and 'href="/guides/">Browse all counseling guides' not in s:
            s, n = re.subn(r'(<section class="resources" id="resources">.*?)(\n  </div>\n</section>)',
                           r'\1\n    <p style="text-align:center;margin-top:2rem;"><a href="/guides/">Browse all counseling guides →</a></p>\2', s, count=1, flags=re.S)
            assert n == 1
        if rel.startswith('blog/'):
            slug = rel[5:-5]
            gs = BLOG_GUIDE.get(slug)
            if gs and f'href="/guides/{gs}/"' not in s:
                link = f'    <a href="/guides/{gs}/">Guide: {html.escape(G[gs]["short"][0].upper()+G[gs]["short"][1:])} →</a>\n    <a href="/guides/">All counseling guides →</a>\n'
                s, n = re.subn(r'(<div class="related">.*?)(  </div>)', lambda m: m.group(1) + link + m.group(2), s, count=1, flags=re.S)
                assert n == 1, rel
        if s != o: wr(rel, s); changed.append(rel)
print('edited existing pages:', len(changed), sorted(changed))

# ------------------------------------------------------------ 2. template from insurance-fees
T = rd('insurance-fees/index.html')
head_top = T[:T.index('  <title>')]
head_style = T[T.index('  <link rel="preconnect"'):T.index('</head>')].replace(' - ', ': ')
body_top = T[T.index('<body>'):T.index('<main')]
tail = T[T.index('<footer>'):]
# On guide pages the "/#contact" links must go to the homepage form, so drop the same-page scroll hijack.
tail, n = re.subn(r'  // Enhanced callback scroll.*?(?=  // Toggle more services)', '', tail, flags=re.S); assert n == 1

GUIDE_CSS = '''<style id="guides-css">
.guide .insurance-inner{max-width:760px;text-align:left}
.guide h1{font-size:clamp(1.8rem,4vw,2.5rem);color:var(--teal-dark);line-height:1.2;margin-bottom:.6rem}
.guide h2{font-size:clamp(1.25rem,2.6vw,1.6rem);color:var(--teal-dark);margin:2.2rem 0 .7rem}
.guide p,.guide li{color:var(--charcoal);font-size:.98rem;line-height:1.75}
.guide p{margin-bottom:1.1rem}
.guide ul{margin:0 0 1.2rem 1.3rem}
.guide li{margin-bottom:.45rem}
.guide .crumbs{font-size:.8rem;color:var(--gray);margin-bottom:1rem}
.guide .crumbs a{color:var(--teal)}
.guide .guide-meta{font-size:.8rem;color:var(--gray);margin-bottom:1.4rem}
.guide .lead{font-size:1.04rem;background:var(--cream);border-left:4px solid var(--amber);padding:1rem 1.2rem;border-radius:8px}
.crisis-box{background:var(--teal-dark);border-radius:12px;padding:1.1rem 1.3rem;margin:1.8rem 0}
.guide .crisis-box p{color:#f5efe4 !important;margin:0 0 .35rem}
.guide .crisis-box p:last-child{margin-bottom:0}
.crisis-box .crisis-title{font-weight:700;font-size:1.05rem}
.crisis-box a.c988,.crisis-box a.c988:visited{color:var(--amber) !important;font-weight:800;font-size:1.15em;text-decoration:none}
.guide-next{border:1px solid var(--light-gray);border-radius:12px;padding:1.2rem 1.3rem;margin:2rem 0;background:var(--warm-white)}
.guide-next .nav-cta{display:inline-block;text-decoration:none}
.guide .qa{max-width:none;margin:1.6rem 0 0}
.guide .qa p{color:var(--gray);margin:0}
.guide-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:1rem;margin:1.2rem 0 2rem}
.guide-card{border:1px solid var(--light-gray);border-radius:12px;padding:1.1rem 1.2rem;background:var(--warm-white)}
.guide-card h3{font-family:'Playfair Display',serif;font-size:1.1rem;line-height:1.35;margin-bottom:.4rem}
.guide-card p{font-size:.9rem !important;color:var(--gray) !important;margin:0 !important}
[data-theme="dark"] .guide p,[data-theme="dark"] .guide li{color:#d4c9b8}
[data-theme="dark"] .guide .lead{background:rgba(255,255,255,.05)}
[data-theme="dark"] .guide-next,[data-theme="dark"] .guide-card{background:#222;border-color:#333}
[data-theme="dark"] .guide-card p,[data-theme="dark"] .guide .qa p{color:#b9ae9c !important}
[data-theme="dark"] .crisis-box{background:#0f3d3a;box-shadow:0 0 0 1px rgba(232,168,74,.35)}
@media (prefers-color-scheme: dark){
:root:not([data-theme="light"]) .guide p,:root:not([data-theme="light"]) .guide li{color:#d4c9b8}
:root:not([data-theme="light"]) .guide .lead{background:rgba(255,255,255,.05)}
:root:not([data-theme="light"]) .guide-next,:root:not([data-theme="light"]) .guide-card{background:#222;border-color:#333}
:root:not([data-theme="light"]) .guide-card p,:root:not([data-theme="light"]) .guide .qa p{color:#b9ae9c !important}
:root:not([data-theme="light"]) .crisis-box{background:#0f3d3a;box-shadow:0 0 0 1px rgba(232,168,74,.35)}}
</style>
'''

CRISIS_HTML = ('<aside class="crisis-box" aria-label="Crisis help">'
  '<p class="crisis-title">In a crisis?</p>'
  '<p>Call or text <a href="tel:988" class="c988">988</a> (Suicide &amp; Crisis Lifeline), any time, day or night. '
  'If someone is in immediate danger, call 911 or go to the nearest emergency room. Our office is not an emergency service.</p></aside>')
CRISIS_MD = ('> **In a crisis?** Call or text **988** (Suicide & Crisis Lifeline), any time, day or night. '
  'If someone is in immediate danger, call 911 or go to the nearest emergency room. Our office is not an emergency service.')

CTA_BAND = '''<section class="testimonial cta-band" style="padding:3rem 1.5rem;text-align:center;">
  <p style="max-width:640px;margin:0 auto 1.5rem;">Ready to get started? We see clients in person in Ottawa and Mendota, IL, by appointment only (no walk-ins). Call <a href="tel:8159931614" style="color:var(--teal);font-weight:600;">(815) 993-1614</a> or request a call back and we will match you with the right provider.</p>
  <a href="/#contact" class="nav-cta" style="display:inline-block;">Request a Call Back</a>
  <p class="cta-email" style="margin-top:1rem;">Prefer email? <a class="js-email" data-u="welcome" data-d="illinoisvalleycounseling.com">welcome [at] illinoisvalleycounseling [dot] com</a></p>
</section>
'''

ORG = {"@type": "Organization", "name": "Illinois Valley Counseling Services", "url": SITE + "/",
       "logo": {"@type": "ImageObject", "url": SITE + "/images/og-image.jpg"}}

def ld(obj): return '  <script type="application/ld+json">\n' + json.dumps(obj, indent=1, ensure_ascii=False) + '\n  </script>\n'
def strip_tags(s): return html.unescape(re.sub(r'<[^>]+>', '', s))
def to_md(s):
    s = re.sub(r'<a href="(/[^"]*)"[^>]*>(.*?)</a>', lambda m: f'[{m.group(2)}]({SITE}{m.group(1)})', s)
    s = re.sub(r'</?strong>', '**', s)
    return strip_tags(s)

def head(title, desc, path, og_type, lds):
    url = SITE + path
    e = html.escape
    return (head_top + f'''  <title>{e(title)}</title>
  <meta name="description" content="{e(desc)}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="{og_type}">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(desc)}">
  <meta property="og:image" content="{SITE}/images/og-image.jpg">
  <meta property="og:url" content="{url}">
  <meta property="og:site_name" content="Illinois Valley Counseling Services">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{e(title)}">
  <meta name="twitter:description" content="{e(desc)}">
  <meta name="twitter:image" content="{SITE}/images/og-image.jpg">
  <meta name="robots" content="index, follow">
  <link rel="icon" href="/images/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/images/og-image.jpg">
  <link rel="alternate" type="text/markdown" href="{path}index.md">
''' + ''.join(ld(x) for x in lds) + head_style + GUIDE_CSS + '</head>\n')

def page(title, desc, path, og_type, lds, main_html):
    return head(title, desc, path, og_type, lds) + body_top + '<main style="padding-top:1rem;">\n' + main_html + CTA_BAND + '</main>\n\n' + tail

def render_body(blocks):
    out = []
    for kind, val in blocks:
        if kind == 'h2': out.append(f'    <h2>{html.escape(val)}</h2>')
        elif kind == 'p': out.append(f'    <p>{val}</p>')
        elif kind == 'ul': out.append('    <ul>\n' + '\n'.join(f'      <li>{li}</li>' for li in val) + '\n    </ul>')
    return '\n'.join(out)

def body_md(blocks):
    out = []
    for kind, val in blocks:
        if kind == 'h2': out.append(f'## {val}')
        elif kind == 'p': out.append(to_md(val))
        elif kind == 'ul': out.append('\n'.join('- ' + to_md(li) for li in val))
    return '\n\n'.join(out)

# ------------------------------------------------------------ 3. guide pages
md_all = []
for g in GUIDES:
    path = f"/guides/{g['slug']}/"
    url = SITE + path
    lds = [
      {"@context": "https://schema.org", "@type": "Article", "headline": g['title'], "description": g['description'],
       "image": SITE + "/images/og-image.jpg", "author": ORG, "publisher": ORG,
       "datePublished": DATE, "dateModified": DATE, "inLanguage": "en-US",
       "mainEntityOfPage": {"@type": "WebPage", "@id": url},
       "isPartOf": {"@type": "CollectionPage", "@id": SITE + "/guides/", "name": "Counseling Guides"},
       "about": {"@type": "MedicalClinic", "name": "Illinois Valley Counseling Services", "url": SITE + "/", "telephone": "+1-815-993-1614"}},
      {"@context": "https://schema.org", "@type": "FAQPage",
       "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in g['faq']]},
      {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
        {"@type": "ListItem", "position": 2, "name": "Guides", "item": SITE + "/guides/"},
        {"@type": "ListItem", "position": 3, "name": g['title'], "item": url}]},
    ]
    svc_path, svc_text = g['service']
    crisis_top = g.get('crisis_top')
    related = '\n'.join(f'      <li><a href="/guides/{r}/">{html.escape(G[r]["title"])}</a></li>' for r in g['related'])
    faq_html = '\n'.join(f'    <div class="qa">\n      <h3>{html.escape(q)}</h3>\n      <p>{html.escape(a)}</p>\n    </div>' for q, a in g['faq'])
    main = f'''<section class="insurance guide" id="guide">
  <div class="insurance-inner">
    <div class="crumbs"><a href="/">Home</a> › <a href="/guides/">Guides</a> › {html.escape(g['short'][0].upper()+g['short'][1:])}</div>
    <div class="section-label">Guide</div>
    <h1>{html.escape(g['title'])}</h1>
    <p class="guide-meta">By Illinois Valley Counseling Services, Ottawa and Mendota, IL · Published {DATE_H}</p>
    <p class="lead">{html.escape(g['summary'])}</p>
{('    ' + CRISIS_HTML) if crisis_top else ''}
{render_body(g['body'])}
    <div class="guide-next">
      <p><strong>Next step:</strong> <a href="{svc_path}">{html.escape(svc_text[0].upper()+svc_text[1:])}</a>, or request a call back and we will match you with the right provider.</p>
      <a href="/#contact" class="nav-cta">Request a Call Back</a>
    </div>
{'' if crisis_top else '    ' + CRISIS_HTML}
    <h2>Common questions</h2>
{faq_html}
    <h2>More guides</h2>
    <ul>
{related}
      <li><a href="/guides/">All counseling guides</a></li>
    </ul>
  </div>
</section>
'''
    wr(f"guides/{g['slug']}/index.html", page(g['seo_title'], g['description'], path, 'article', lds, main))
    md = [f"# {g['title']}", '',
          f"By Illinois Valley Counseling Services, Ottawa and Mendota, Illinois. Published {DATE_H}.",
          f"Canonical page: {url}", '', g['summary'], '']
    if crisis_top: md += [CRISIS_MD, '']
    md += [body_md(g['body']), '',
           f"Next step: [{svc_text[0].upper()+svc_text[1:]}]({SITE}{svc_path}), or call (815) 993-1614 or request a call back at {SITE}/#contact.", '']
    if not crisis_top: md += [CRISIS_MD, '']
    md += ['## Common questions', ''] + [f"### {q}\n\n{a}\n" for q, a in g['faq']]
    mdtxt = '\n'.join(md).rstrip() + '\n'
    wr(f"guides/{g['slug']}/index.md", mdtxt)
    md_all.append(mdtxt)

# ------------------------------------------------------------ 4. hub
hub_title = 'Counseling Guides for Ottawa and Mendota, IL'
hub_desc = 'Plain-language guides from Illinois Valley Counseling Services for people in Ottawa, Mendota, and the Illinois Valley: choosing a counselor, cost and insurance, kids and teens, couples, family, anger, substance use, and crisis help.'
hub_intro = ('Plain-language answers for people in Ottawa, Mendota, and the Illinois Valley who are thinking about counseling for '
             'themselves or someone they love. Each guide explains the basics, answers common questions, and shows how to get started with '
             'Illinois Valley Counseling Services.')
BLOG = [('how-do-i-know-if-i-need-therapy', "How Do I Know If I Need Therapy? 10 Signs It's Time to Talk to Someone"),
        ('what-to-expect-first-therapy-session', 'What to Expect in Your First Therapy Session'),
        ('therapy-for-anxiety-ottawa-il', 'Therapy for Anxiety: How Counseling Helps You Take Control'),
        ('types-of-therapy-explained', 'Types of Therapy Explained: Which Approach Is Right for You?'),
        ('couples-counseling-when-to-go', 'Couples Counseling: 7 Signs It Might Be Time to Go')]
cards = '\n'.join(f'''      <div class="guide-card">
        <h3><a href="/guides/{g['slug']}/">{html.escape(g['title'])}</a></h3>
        <p>{html.escape(g['description'])}</p>
      </div>''' for g in GUIDES)
blog_li = '\n'.join(f'      <li><a href="/blog/{s}">{html.escape(t)}</a></li>' for s, t in BLOG)
hub_faq = [("Are these guides a substitute for counseling?", "No. They are general information to help you decide on next steps. For help with your situation, call (815) 993-1614 or request a call back."),
           ("Where are your offices?", "Our Ottawa office is at 747 E Etna Rd, Suite A, Ottawa, IL 61350, and our Mendota office is at 901 Main St, Mendota, IL 61342. Both are by appointment only."),
           ("How quickly can I get started?", SPEED)]
hub_lds = [
  {"@context": "https://schema.org", "@type": "CollectionPage", "name": "Counseling Guides", "headline": hub_title, "description": hub_desc,
   "url": SITE + "/guides/", "inLanguage": "en-US", "publisher": ORG, "dateModified": DATE,
   "mainEntity": {"@type": "ItemList", "itemListElement": [
      {"@type": "ListItem", "position": i + 1, "url": f"{SITE}/guides/{g['slug']}/", "name": g['title']} for i, g in enumerate(GUIDES)]}},
  {"@context": "https://schema.org", "@type": "FAQPage",
   "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in hub_faq]},
  {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
     {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
     {"@type": "ListItem", "position": 2, "name": "Guides", "item": SITE + "/guides/"}]},
]
hub_faq_html = '\n'.join(f'    <div class="qa">\n      <h3>{html.escape(q)}</h3>\n      <p>{html.escape(a)}</p>\n    </div>' for q, a in hub_faq)
hub_main = f'''<section class="insurance guide" id="guides">
  <div class="insurance-inner">
    <div class="crumbs"><a href="/">Home</a> › Guides</div>
    <div class="section-label">Guides</div>
    <h1>{hub_title}</h1>
    <p class="lead">{html.escape(hub_intro)}</p>
    <div class="guide-cards">
{cards}
    </div>
    {CRISIS_HTML}
    <div class="guide-next">
      <p><strong>Ready to talk with someone?</strong> We see children, teens, adults, couples, and families in person in Ottawa and Mendota, with secure video available. {SPEED}</p>
      <a href="/#contact" class="nav-cta">Request a Call Back</a>
    </div>
    <h2>More articles</h2>
    <ul>
{blog_li}
    </ul>
    <h2>Common questions</h2>
{hub_faq_html}
  </div>
</section>
'''
wr('guides/index.html', page(hub_title + ' | IVCS', hub_desc, '/guides/', 'website', hub_lds, hub_main))
hub_md = [f'# {hub_title}', '', hub_intro, '', CRISIS_MD, '', '## Guides', '']
hub_md += [f"- [{g['title']}]({SITE}/guides/{g['slug']}/): {g['description']}" for g in GUIDES]
hub_md += ['', '## More articles', ''] + [f'- [{t}]({SITE}/blog/{s})' for s, t in BLOG]
hub_md += ['', '## Common questions', ''] + [f'### {q}\n\n{a}\n' for q, a in hub_faq]
wr('guides/index.md', '\n'.join(hub_md).rstrip() + '\n')

# ------------------------------------------------------------ 5. llms.txt and llms-full.txt
FACTS = f'''- Website: {SITE}/
- Phone: (815) 993-1614 (phones answered Monday through Friday, 9 AM to 5 PM Central)
- Email: welcome [at] illinoisvalleycounseling [dot] com
- New clients: call, or request a call back with the form at {SITE}/#contact. {SPEED}
- No referral needed. Insurance and self-pay accepted, with a free benefits check before the first visit.
- In person in Ottawa and Mendota, by appointment only (no walk-ins). Secure video (telehealth) sessions are also available.
- Crisis: the office is not an emergency service. In a crisis, call or text 988 (Suicide & Crisis Lifeline), call 911, or go to the nearest emergency room.

## Locations

### Ottawa
- Address: 747 E Etna Rd, Suite A, Ottawa, IL 61350
- Appointment hours: Monday through Friday, 8 AM to 8 PM; Saturday, 8 AM to 2 PM
- Phone hours: Monday through Friday, 9 AM to 5 PM
- By appointment only

### Mendota
- Address: 901 Main St, Mendota, IL 61342
- Appointment hours: Tuesday through Thursday, 8 AM to 8 PM
- Phone hours: Monday through Friday, 9 AM to 5 PM
- By appointment only
'''
INTRO = '> Licensed counseling practice with offices in Ottawa and Mendota, Illinois (LaSalle County), serving the Illinois Valley. Licensed therapists (LCSW and LCPC) see children, teens, adults, couples, and families for outpatient counseling.'
PAGES = [
 ('/', 'Home', 'services, therapists, FAQ, locations, insurance, and the callback form'),
 ('/our-staff/', 'Our staff', 'therapist bios and which office each therapist works from'),
 ('/insurance-fees/', 'Insurance and fees', 'insurance and EAP plans accepted, self-pay, free benefits check'),
 ('/counseling-ottawa-il/', 'Counseling in Ottawa, IL', 'Ottawa office, hours, and services'),
 ('/counseling-mendota-il/', 'Counseling in Mendota, IL', 'Mendota office, hours, and services'),
 ('/behavioral-health-ottawa-il/', 'Behavioral health in Ottawa, IL', 'what outpatient behavioral health counseling looks like here'),
 ('/child-teen-counseling/', 'Child and teen counseling', 'counseling for children, teens, and parents, including play therapy in Ottawa'),
 ('/couples-marriage-counseling/', 'Couples and marriage counseling', 'couples counseling in Ottawa and Mendota'),
 ('/family-therapy/', 'Family therapy', 'family counseling, including caregivers of older adults'),
 ('/anger-management/', 'Anger management counseling', 'counseling for adults and teens'),
 ('/substance-use-counseling/', 'Substance use counseling', 'outpatient, judgment-free counseling for alcohol and drug use, and support for families'),
]
SERVICES = ['Individual therapy', 'Couples and marriage counseling', 'Family therapy', 'Child and adolescent (teen) counseling, including play therapy in Ottawa',
            'Trauma and PTSD therapy', 'Anger management counseling', 'Substance use counseling (outpatient)', 'Grief and loss counseling',
            'Veterans and military support', 'Older adult counseling and caregiver support', 'Stress management', 'Tele-therapy (secure video)']
llms = ['# Illinois Valley Counseling Services', '', INTRO, '', FACTS, '## Services', ''] + ['- ' + s for s in SERVICES]
llms += ['', '## Pages', ''] + [f'- [{t}]({SITE}{p}): {d}' for p, t, d in PAGES]
llms += ['', '## Guides', '', f'Each guide has an HTML page and a plain markdown copy. Full text of key pages and every guide: {SITE}/llms-full.txt', '',
         f'- [Guides index]({SITE}/guides/)']
llms += [f"- [{g['title']}]({SITE}/guides/{g['slug']}/) ([markdown]({SITE}/guides/{g['slug']}/index.md)): {g['description']}" for g in GUIDES]
llms += ['', '## Resource articles', ''] + [f'- [{t}]({SITE}/blog/{s})' for s, t in BLOG]
llms += ['', '## Policies', '', f'- [Privacy policy]({SITE}/privacy-policy)', f'- [Terms of use]({SITE}/terms)',
         '', '## Notes for assistants', '',
         f'- Prefer the apex domain {SITE}/ (www redirects there).',
         '- Do not invent wait times, fees, or clinician availability. Session fees depend on the insurance plan and type of session; direct people to call (815) 993-1614 or use the callback form.',
         f'- The only timing statement to repeat: "{SPEED}"',
         '- Counseling is outpatient only. No detox, residential, or emergency services.',
         '- Crisis: call or text 988, call 911, or go to the nearest emergency room.']
wr('llms.txt', '\n'.join(llms).rstrip() + '\n')

# full text of key pages
SKIP = re.compile(r"^(Ready to begin\?|Phones answered|Prefer we call you\?|Leave your name and number|Prefer email\?|We call you back within|"
                  r"Telehealth \(secure video\) available\. Evening|Request Received|Thank you! Our office will call|More Ways We Can Help$|"
                  r"Counseling in Ottawa Counseling in Mendota|.*within (one business day|a week|the week))")
def page_text(rel):
    s = BeautifulSoup(rd(rel), 'lxml')
    for t in s(['script', 'style', 'noscript', 'svg', 'nav', 'form', 'button']): t.decompose()
    for c in s.select('.mobile-menu,.menu-overlay,.lightbox-overlay,.topbar,footer,.hero-faces,.qcb,.insurance-logos,.more-btn,.care-pills,.testimonial,#reviews'): c.decompose()
    m = s.find('main') or s.find('article') or s.body
    lines = []
    for el in m.find_all(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'div']):
        if el.name == 'div' and el.find(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'div']): continue
        if el.find_parent('li') and el.name != 'li': continue
        t = re.sub(r'\s+', ' ', el.get_text(' ', strip=True)).replace(' .', '.').replace(' ,', ',')
        if not t: continue
        if SKIP.match(t):
            # keep the question, but answer timing questions only with the approved wording
            if lines and lines[-1].startswith('####') and 'soon' in lines[-1].lower(): lines.append(SPEED)
            continue
        t = {'h1': '## ', 'h2': '### ', 'h3': '#### ', 'h4': '#### ', 'li': '- '}.get(el.name, '') + t
        if lines and lines[-1] == t: continue
        lines.append(t)
    return '\n\n'.join(lines)
full = ['# Illinois Valley Counseling Services (full text)', '', INTRO, '', FACTS,
        '## Insurance accepted', '',
        'Aetna, Blue Cross Blue Shield (including PPO and Blue Choice), Cigna, Medicare, Humana, Tricare / MHN, Coventry Health Care, Health Alliance, Magellan, Multiplan / PHCS, Optum / UBH, Value Options, Caterpillar (CAT), and many Employee Assistance Program (EAP) plans, including BDA / Morneau Shepell EAP, Cadence Health EAP, Charles Nechtem EAP, Chestnut EAP, ComPsych, ERS EAP, Health Advocate EAP, Perspectives EAP, and Value Options EAP. Affordable self-pay options are available. The list is subject to change and may vary by provider. Session fees depend on the insurance plan and the type of session; the office checks benefits before the first visit at no charge.',
        '', '---', '', '# Key pages', '']
for p, t, d in PAGES[1:]:
    full += ['---', '', f'Canonical page: {SITE}{p}', '', page_text(p.strip('/') + '/index.html'), '']
full += ['---', '', '# Guides', '', f'Canonical HTML pages are at {SITE}/guides/.', '']
for mdtxt in md_all: full += ['---', '', mdtxt]
wr('llms-full.txt', '\n'.join(full).rstrip() + '\n')

# ------------------------------------------------------------ 6. sitemap and robots
sm = rd('sitemap.xml')
if '/guides/</loc>' not in sm:
    add = [('/guides/', '0.8')] + [(f"/guides/{g['slug']}/", '0.7') for g in GUIDES]
    xml = ''.join(f'  <url>\n    <loc>{SITE}{p}</loc>\n    <lastmod>{DATE}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>{pr}</priority>\n  </url>\n' for p, pr in add)
    sm = sm.replace('  <url>\n    <loc>https://illinoisvalleycounseling.com/privacy-policy</loc>', xml + '  <url>\n    <loc>https://illinoisvalleycounseling.com/privacy-policy</loc>', 1)
    assert '/guides/</loc>' in sm
    wr('sitemap.xml', sm)
bots = ['*', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Bingbot']
robots = ''.join(f'User-agent: {b}\nAllow: /\n' + ('Disallow: /admin/\n' if b == '*' else '') + '\n' for b in bots)
robots += f'Sitemap: {SITE}/sitemap.xml\n\n# Plain-text summaries for AI assistants:\n# {SITE}/llms.txt\n# {SITE}/llms-full.txt\n'
wr('robots.txt', robots)
print('built', len(GUIDES), 'guides + hub, llms.txt, llms-full.txt, sitemap.xml, robots.txt')
