"""Builds Wisata_Riau_Website_Documentation.pdf (A4 landscape) from screenshots/ + manifest.json. Uses Pillow only."""
import json, math, hashlib, os, datetime, textwrap
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1600, 1131            # A4 landscape ratio (1.414)
MX, TOP, BOTTOM = 80, 100, 1060
IMG_W, IMG_H = 1440, BOTTOM - TOP   # 960px tall window
SLICE = 900
FD = "/usr/share/fonts/truetype/dejavu/"
f = lambda n, s: ImageFont.truetype(FD + n, s)
F_T, F_S, F_B, F_SM = f("DejaVuSans-Bold.ttf", 30), f("DejaVuSans.ttf", 20), f("DejaVuSans.ttf", 22), f("DejaVuSans.ttf", 18)
F_BIG, F_MID = f("DejaVuSans-Bold.ttf", 72), f("DejaVuSans.ttf", 30)
INK, MUTE, LINE, ACC = (24, 32, 38), (110, 118, 124), (210, 214, 218), (0, 106, 96)

data = json.load(open(f"{HERE}/manifest.json"))
M, FAIL = data["manifest"], data["failures"]
SECTIONS = {"2": "Homepage", "3": "Public catalog and search/filter", "4": "Destination detail pages",
            "5": "Admin login and dashboard", "6": "Destination management and CRUD forms",
            "7": "Other implemented features", "8": "Final verification report"}
date = datetime.date.today().strftime("%d %B %Y")

def blank(): 
    im = Image.new("RGB", (W, H), "white"); return im, ImageDraw.Draw(im)
def chrome(d, title, sub, n, total):
    d.text((MX, 34), title, font=F_T, fill=INK)
    d.text((MX, 72), sub, font=F_SM, fill=MUTE)
    d.line((MX, TOP - 8, W - MX, TOP - 8), fill=LINE, width=2)
    d.line((MX, H - 54, W - MX, H - 54), fill=LINE, width=1)
    d.text((MX, H - 42), "Wisata Riau - Website Documentation", font=F_SM, fill=MUTE)
    t = f"Page {n} of {total}"; d.text((W - MX - d.textlength(t, font=F_SM), H - 42), t, font=F_SM, fill=MUTE)

# ---- plan pages ----
plan = []   # dicts: kind, section, title, sub, crop
order = sorted(M, key=lambda e: (int(e["section"]), e["id"]))
for e in order:
    im = Image.open(f"{HERE}/screenshots/{e['id']}.png"); w, h = im.size
    n = 1 if h <= IMG_H else math.ceil((h - SLICE) / (SLICE - 40)) + 1
    step = 0 if n == 1 else (h - min(SLICE, h)) / (n - 1)
    for i in range(n):
        top = round(i * step); bottom = h if n == 1 else min(h, top + SLICE)
        part = "" if n == 1 else f" - part {i+1}/{n}"
        plan.append(dict(kind="shot", section=e["section"], id=e["id"], title=f"{e['section']}. {e['title']}{part}",
                         sub=f"Route: {e['route']}" + (f"   |   {e['note']}" if e["note"] else "") + f"   |   viewport 1440x900, full page {h}px", crop=(0, top, w, bottom)))

# ---- verification report text ----
files = [e["id"] for e in M]
hashes = {}
for i in files: hashes.setdefault(hashlib.md5(open(f"{HERE}/screenshots/{i}.png", "rb").read()).hexdigest(), []).append(i)
dups = [v for v in hashes.values() if len(v) > 1]
broken = [e for e in M if e["brokenImages"]]
loading = [e for e in M if e["loadingVisible"]]
pub = [e for e in M if not e["route"].startswith("/admin")]
adm = [e for e in M if e["route"].startswith("/admin")]
routes_pub = sorted({e["route"] for e in pub if "does-not-exist" not in e["route"]})
routes_adm = sorted({e["route"] for e in adm})
dest_n = sum(1 for e in M if e["id"].split("-")[1] == "destination")
lines = [("h", "Capture summary"),
 ("p", f"Screenshots captured: {len(M)} ({len(pub)} public, {len(adm)} admin). Captured on {data['capturedAt'][:19].replace('T',' ')} UTC from the running app at {data['base']}, viewport {data['viewport']}, full-page."),
 ("p", f"Destination detail pages captured: {dest_n}. Unique public routes: {len(routes_pub)}. Unique admin routes: {len(routes_adm)}."),
 ("p", "All content shown is real data from the application's database. Nothing was reset, reseeded, saved, edited or deleted while capturing. The create and edit forms were only opened; the validation screenshot comes from pressing Save on an empty form, which stores nothing."),
 ("h", "Automatic checks"),
 ("p", f"Pages with broken or unloaded images: {len(broken)}" + (": " + ", ".join(e['id'] for e in broken) if broken else ". Every <img> on every captured page had loaded (non-zero natural size) before its screenshot.")),
 ("p", f"Pages captured while a loading indicator was still visible: {len(loading)}" + (": " + ", ".join(e['id'] for e in loading) if loading else ".")),
 ("p", "Byte-identical screenshots: " + ("none." if not dups else "; ".join(" = ".join(v) for v in dups) + ".")),
 ("p", "The Next.js development-tools badge was hidden in screenshots because it is development tooling, not part of the website. The 'Page studio' bar at the top of public pages is part of the application and is shown."),
 ("h", "Public routes documented"), ("p", ",  ".join(routes_pub)),
 ("h", "Admin routes documented"), ("p", ",  ".join(routes_adm))] + [
 ("h", "Not captured / limitations")]
if FAIL: lines += [("b", f"{x['route']} ({x['id']}): {x['error']}") for x in FAIL]
else: lines.append(("p", "No capture failed."))
lines += [("b", "News/posts: the collection exists in the admin, but it contains no documents, so only its empty list and create form are shown."),
          ("b", "Edit form: only the first destination (alphabetically) is shown as a representative; the other destination edit forms share the same layout."),
          ("b", "Create/Edit/Delete were not executed to avoid changing the database. Successful save, upload and delete results are therefore not shown."),
          ("b", "Admin account: the existing development account was used; its password is masked and never shown."),
          ("b", "Page content is the live local database at capture time; the sandbox resets can change it.")]
def paginate(lines):
    pages, cur, y = [], [], 0
    for kind, t in lines:
        wrapped = textwrap.wrap(t, 105 if kind != "b" else 100, break_long_words=False) or [""]
        hgt = (46 if kind == "h" else 0) + len(wrapped) * 30 + (8 if kind != "h" else 0)
        if (y + hgt + (150 if kind == 'h' else 0) > BOTTOM - TOP - 20) and cur: pages.append(cur); cur, y = [], 0
        cur.append((kind, wrapped)); y += hgt
    if cur: pages.append(cur)
    return pages
rep_pages = paginate(lines)
for i, pg in enumerate(rep_pages): plan.append(dict(kind="report", section="8", title="8. Final verification report" + (f" - part {i+1}/{len(rep_pages)}" if len(rep_pages) > 1 else ""), sub=f"Generated {date}", lines=pg))

# ---- contents page numbers ----
first = {}
for idx, p in enumerate(plan):
    first.setdefault(p["section"], idx + 3)   # cover=1, contents=2
total = len(plan) + 2

pages = []
# cover
im, d = blank()
d.rectangle((0, 0, 28, H), fill=ACC)
d.text((140, 330), "Wisata Riau", font=F_BIG, fill=INK)
d.text((140, 430), "Website Documentation", font=F_MID, fill=ACC)
d.text((140, 500), "Visual walkthrough of the public website and the admin dashboard", font=F_B, fill=MUTE)
d.text((140, 740), f"Documentation date: {date}", font=F_B, fill=INK)
d.text((140, 780), f"{len(M)} screenshots  |  {total} pages  |  viewport 1440 x 900", font=F_S, fill=MUTE)
pages.append(im)
# contents
im, d = blank(); chrome(d, "Contents", "Sections of this document", 2, total)
y = 150
for k, name in SECTIONS.items():
    d.text((MX + 20, y), f"{k}. {name}", font=F_B, fill=INK)
    t = f"page {first.get(k, '-')}"; d.text((W - MX - 20 - d.textlength(t, font=F_B), y), t, font=F_B, fill=MUTE)
    d.line((MX + 20, y + 40, W - MX - 20, y + 40), fill=LINE); y += 62
d.text((MX + 20, y + 20), "Section 1 is this cover page and contents.", font=F_SM, fill=MUTE)
pages.append(im)
# content
for idx, p in enumerate(plan):
    im, d = blank(); chrome(d, p["title"], p["sub"], idx + 3, total)
    if p["kind"] == "shot":
        s = Image.open(f"{HERE}/screenshots/{p['id']}.png").convert("RGB").crop(p["crop"])
        assert s.size[0] == IMG_W, s.size
        im.paste(s, (MX, TOP)); d.rectangle((MX - 1, TOP - 1, MX + s.size[0], TOP + s.size[1]), outline=LINE)
    else:
        y = TOP + 20
        for kind, wr in p["lines"]:
            if kind == "h": y += 14; d.text((MX, y), wr[0], font=f("DejaVuSans-Bold.ttf", 24), fill=ACC); y += 46 - 14; continue
            for j, ln in enumerate(wr):
                d.text((MX + (24 if kind == "b" else 0), y), (("- " if j == 0 else "  ") if kind == "b" else "") + ln, font=F_S, fill=INK); y += 30
            y += 8
    pages.append(im)
out = f"{HERE}/Wisata_Riau_Website_Documentation.pdf"
pages[0].save(out, "PDF", save_all=True, append_images=pages[1:], resolution=W / 11.693, quality=72)
print("pages", len(pages), "size", os.path.getsize(out), "dups", dups)
