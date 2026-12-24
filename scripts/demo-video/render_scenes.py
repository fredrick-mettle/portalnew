#!/usr/bin/env python3
"""Render the illustrated scenes for the METPORTAL walkthrough video.

Every screen is drawn to match the real app's design tokens (src/index.css):
cream background, brand green, gold accents, white rounded cards, zinc text.
Outputs 1920x1080 PNGs into build/demo-video/scenes/.
"""
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'build', 'demo-video', 'scenes')

# --- Design tokens (from src/index.css) ---
GREEN_D = '#196340'; GREEN = '#1f7d4e'; GREEN_L = '#2f9c64'; GREEN_PALE = '#dcf3e5'; GREEN_PALE2 = '#f0faf4'
GOLD = '#e6a93a'; GOLD_D = '#be6f18'; GOLD_PALE = '#f9edcc'
CREAM = '#faf7f0'; CREAM2 = '#f3ecdd'; CREAM3 = '#e7dcc5'
INK = '#27272a'; ZINC = '#71717a'; ZINC_L = '#a1a1aa'
WHITE = '#ffffff'; RED = '#dc2626'; RED_PALE = '#fee2e2'

FDIR = '/usr/share/fonts/truetype/dejavu'
def F(size, bold=False):
    return ImageFont.truetype(os.path.join(FDIR, 'DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf'), size)

def text(d, xy, s, size, fill=INK, bold=False, anchor=None):
    d.text(xy, s, font=F(size, bold), fill=fill, anchor=anchor)

def rrect(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)

def bg():
    img = Image.new('RGB', (W, H), CREAM)
    d = ImageDraw.Draw(img)
    # soft decorations
    d.ellipse([W - 620, -320, W + 220, 420], fill=GREEN_PALE2)
    d.ellipse([-260, H - 420, 340, H + 200], fill=GOLD_PALE)
    return img, d

def chip(d, x, y, label, fill=GREEN, tcolor=WHITE, size=26, pad_x=26, pad_y=12, bold=True):
    f = F(size, bold)
    w = d.textlength(label, font=f)
    box = [x, y, x + w + 2 * pad_x, y + size + 2 * pad_y + 6]
    rrect(d, box, (box[3] - box[1]) // 2, fill=fill)
    d.text((x + pad_x, y + pad_y), label, font=f, fill=tcolor)
    return box[2]

def section_tag(d, n, label):
    chip(d, 60, 52, f'{n:02d}', fill=GOLD, tcolor='#3b2a06', size=30, pad_x=22, pad_y=10)
    text(d, (152, 58), label, 34, INK, bold=True)

def watermark(d):
    text(d, (W - 60, H - 52), 'metportal.vercel.app', 26, ZINC, anchor='ra')

def window(d, x, y, w, h, url='metportal.vercel.app', bar=CREAM2):
    """Browser-style app window; returns the inner content box."""
    rrect(d, [x + 14, y + 18, x + w + 14, y + h + 18], 26, fill='#efe7d6')  # shadow
    rrect(d, [x, y, x + w, y + h], 26, fill=WHITE, outline=CREAM3, width=2)
    rrect(d, [x, y, x + w, y + 64], 26, fill=bar)
    d.rectangle([x, y + 40, x + w, y + 64], fill=bar)
    for i, c in enumerate(['#e06d5e', '#e0b25e', '#7bbf7a']):
        d.ellipse([x + 30 + i * 38, y + 22, x + 52 + i * 38, y + 44], fill=c)
    pill = [x + 170, y + 14, x + 170 + 560, y + 52]
    rrect(d, pill, 19, fill=WHITE)
    text(d, (x + 190, y + 20), url, 24, ZINC)
    return (x + 34, y + 92, x + w - 34, y + h - 30)

def button(d, x, y, label, kind='primary', size=28, h=76):
    f = F(size, True)
    w = d.textlength(label, font=f) + 64
    if kind == 'primary':
        rrect(d, [x, y, x + w, y + h], 18, fill=GREEN)
        tc = WHITE
    elif kind == 'gold':
        rrect(d, [x, y, x + w, y + h], 18, fill=GOLD)
        tc = '#3b2a06'
    else:
        rrect(d, [x, y, x + w, y + h], 18, fill=WHITE, outline=CREAM3, width=3)
        tc = INK
    d.text((x + 32, y + (h - size) // 2 - 4), label, font=f, fill=tc)
    return int(w)

def field(d, x, y, w, label, value, h=84):
    text(d, (x, y), label, 24, ZINC, bold=True)
    rrect(d, [x, y + 36, x + w, y + 36 + h], 16, fill=WHITE, outline=CREAM3, width=3)
    text(d, (x + 24, y + 36 + h // 2 - 16), value, 28, INK)
    return y + 36 + h

def flag(d, x, y, w=120):
    h = int(w * 2 / 3)
    d.rectangle([x, y, x + w, y + h // 3], fill='#ce1126')
    d.rectangle([x, y + h // 3, x + w, y + 2 * h // 3], fill='#fcd116')
    d.rectangle([x, y + 2 * h // 3, x + w, y + h], fill='#006b3f')
    # black star (simplified 5-point)
    import math
    cx, cy, R = x + w / 2, y + h / 2, h / 4
    pts = []
    for i in range(10):
        r = R if i % 2 == 0 else R * 0.42
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, fill='#111111')

def logo(d, x, y, size=54, dark=True):
    c = GREEN_D if dark else WHITE
    # mark: rounded square with M
    s = size + 22
    rrect(d, [x, y, x + s, y + s], 16, fill=GREEN)
    text(d, (x + s / 2, y + s / 2), 'M', size, WHITE, bold=True, anchor='mm')
    text(d, (x + s + 20, y + s / 2), 'METPORTAL', size + 6, c, bold=True, anchor='lm')

def person(d, x, y, r=34, fill=GREEN_PALE, head=GREEN):
    d.ellipse([x - r, y - r, x + r, y + r], fill=fill)
    d.ellipse([x - r * 0.38, y - r * 0.62, x + r * 0.38, y + r * 0.14], fill=head)
    d.pieslice([x - r * 0.62, y - r * 0.05, x + r * 0.62, y + r * 1.1], 180, 360, fill=head)

def save(img, name):
    os.makedirs(OUT, exist_ok=True)
    img.save(os.path.join(OUT, name), quality=95)
    print('rendered', name)

# ---------------------------------------------------------------- scenes

def s01_title():
    img, d = bg()
    logo(d, W // 2 - 330, 300, 96)
    d.rectangle([W // 2 - 330, 470, W // 2 + 330, 482], fill=GOLD)
    text(d, (W // 2, 560), 'Results · Report cards · Fees · Attendance', 46, INK, bold=True, anchor='mm')
    text(d, (W // 2, 640), 'for basic schools in Ghana', 40, ZINC, anchor='mm')
    flag(d, W // 2 - 60, 710, 120)
    text(d, (W // 2, 880), 'A quick tour of how the school day runs on METPORTAL', 34, ZINC, anchor='mm')
    watermark(d)
    save(img, 's01_title.png')

def s02_landing():
    img, d = bg()
    section_tag(d, 1, 'The public website')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    logo(d, x0 + 10, y0 - 8, 40)
    f28 = F(28, True)
    nav2w = d.textlength('Register your school', font=f28)
    nav1w = d.textlength('Check results', font=f28)
    text(d, (x1 - 40 - nav2w, y0 + 8), 'Register your school', 28, INK, bold=True)
    text(d, (x1 - 40 - nav2w - 56 - nav1w, y0 + 8), 'Check results', 28, INK, bold=True)
    d.line([x0, y0 + 90, x1, y0 + 90], fill=CREAM2, width=3)
    text(d, (x0 + 60, y0 + 170), 'Check exam results', 76, INK, bold=True)
    text(d, (x0 + 60, y0 + 290), 'Admissions, attendance, results, report cards', 34, ZINC)
    text(d, (x0 + 60, y0 + 345), 'and fees — one simple app for the whole school.', 34, ZINC)
    button(d, x0 + 60, y0 + 440, 'Register your school', 'primary')
    button(d, x0 + 480, y0 + 440, 'Check results', 'ghost')
    text(d, (x0 + 60, y0 + 560), '14-day free trial · No card needed', 29, GOLD_D, bold=True)
    text(d, (x0 + 60, y0 + 610), 'GH₵100/month after — pay with MoMo: 0541122652', 27, ZINC)
    # mini report card on the right
    cx, cy = x1 - 640, y0 + 150
    rrect(d, [cx + 10, cy + 12, cx + 590, cy + 560], 22, fill='#efe7d6')
    rrect(d, [cx, cy, cx + 580, cy + 548], 22, fill=WHITE, outline=CREAM3, width=2)
    text(d, (cx + 290, cy + 40), 'SUNRISE BASIC SCHOOL', 27, GREEN_D, bold=True, anchor='mm')
    text(d, (cx + 290, cy + 82), 'Motto: Knowledge is light · TERMINAL REPORT', 20, ZINC, anchor='mm')
    d.line([cx + 40, cy + 116, cx + 540, cy + 116], fill=CREAM2, width=2)
    text(d, (cx + 40, cy + 140), 'Ama Serwaa Mensah', 34, INK, bold=True)
    text(d, (cx + 40, cy + 192), 'Basic 4 · Term 1, 2026/2027', 24, ZINC)
    text(d, (cx + 40, cy + 226), 'Position 3rd of 28', 24, GREEN_D, bold=True)
    rrect(d, [cx + 40, cy + 274, cx + 250, cy + 408], 18, fill=GREEN_PALE2, outline=GREEN_PALE, width=2)
    text(d, (cx + 145, cy + 318), 'Avg', 24, ZINC, anchor='mm')
    text(d, (cx + 145, cy + 366), '72.4%', 40, GREEN_D, bold=True, anchor='mm')
    rrect(d, [cx + 280, cy + 274, cx + 540, cy + 408], 18, fill=GOLD_PALE, outline='#f3da95', width=2)
    text(d, (cx + 410, cy + 318), 'Attendance', 24, ZINC, anchor='mm')
    text(d, (cx + 410, cy + 366), 'Excellent', 34, GOLD_D, bold=True, anchor='mm')
    text(d, (cx + 40, cy + 444), '“A very steady term. Keep reading every day.”', 21, ZINC)
    text(d, (cx + 40, cy + 478), '— Class Teacher', 21, ZINC, bold=True)
    watermark(d)
    save(img, 's02_landing.png')

def s03_signin():
    img, d = bg()
    section_tag(d, 2, 'Everyone has their own sign-in')
    # login card
    x, y, w, h = 150, 200, 760, 780
    rrect(d, [x + 12, y + 14, x + w + 12, y + h + 14], 26, fill='#efe7d6')
    rrect(d, [x, y, x + w, y + h], 26, fill=WHITE, outline=CREAM3, width=2)
    logo(d, x + 60, y + 46, 44)
    yy = field(d, x + 60, y + 170, w - 120, 'School name', "St. Mary's Basic School")
    yy = field(d, x + 60, yy + 34, w - 120, 'Username', 'grace')
    yy = field(d, x + 60, yy + 34, w - 120, 'Password', '••••••••')
    button(d, x + 60, yy + 44, 'Sign in', 'primary', h=80)
    button(d, x + 300, yy + 44, 'Try a demo school', 'ghost', h=80)
    text(d, (x + 60, yy + 150), 'Works on any phone or computer · installs like an app', 26, ZINC)
    # roles on the right
    rx = 1030
    text(d, (rx, 220), 'One login each — the right tools for every role', 31, INK, bold=True)
    roles = [
        ('School admin', 'runs the school office', GREEN),
        ('Headteacher', 'sees everything, approves results', GOLD_D),
        ('Teacher', 'only their own classes & subjects', GREEN_L),
        ('Accountant', 'fees and payments', GOLD),
    ]
    ry = 320
    for name, desc, c in roles:
        rrect(d, [rx, ry, rx + 740, ry + 128], 22, fill=WHITE, outline=CREAM3, width=2)
        person(d, rx + 74, ry + 64, 40, fill=CREAM2, head=c)
        text(d, (rx + 150, ry + 28), name, 34, INK, bold=True)
        text(d, (rx + 150, ry + 76), desc, 27, ZINC)
        ry += 158
    watermark(d)
    save(img, 's03_signin.png')

def s04_dashboard():
    img, d = bg()
    section_tag(d, 3, 'The dashboard — the day at a glance')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    logo(d, x0 + 10, y0 - 12, 36)
    text(d, (x1 - 460, y0 - 2), 'Sync & Backup   Settings', 26, ZINC, bold=True)
    d.line([x0, y0 + 78, x1, y0 + 78], fill=CREAM2, width=3)
    text(d, (x0, y0 + 110), 'Good morning, Grace 👋'.replace(' 👋', ''), 46, INK, bold=True)
    text(d, (x0, y0 + 180), 'Term 1 · 2026/2027 · Sunrise Basic School', 28, ZINC)
    stats = [
        ('110', 'Students enrolled', GREEN_PALE2, GREEN_D),
        ('96%', 'Attendance today', GREEN_PALE2, GREEN_D),
        ('GH₵ 45,000', 'Fees collected this term', GOLD_PALE, GOLD_D),
    ]
    sx = x0
    for val, lab, fill, tc in stats:
        rrect(d, [sx, y0 + 250, sx + 500, y0 + 450], 22, fill=fill, outline=CREAM3, width=2)
        text(d, (sx + 40, y0 + 300), val, 56, tc, bold=True)
        text(d, (sx + 40, y0 + 384), lab, 27, ZINC)
        sx += 550
    text(d, (x0, y0 + 488), 'Quick actions', 34, INK, bold=True)
    acts = ['Mark attendance', 'Enter scores', 'Record payment', 'Print report cards']
    ax = x0
    for a in acts:
        w = button(d, ax, y0 + 544, a, 'ghost', size=26, h=72)
        ax += w + 26
    rrect(d, [x0, y0 + 652, x0 + 920, y0 + 738], 18, fill=GREEN_PALE2, outline=GREEN_PALE, width=2)
    text(d, (x0 + 30, y0 + 676), '✓  Attendance recorded today — JHS 2 and JHS 3 still to mark', 27, GREEN_D, bold=True)
    watermark(d)
    save(img, 's04_dashboard.png')

def s05_setup():
    img, d = bg()
    section_tag(d, 4, 'Set up in an afternoon')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    text(d, (x0, y0 - 8), 'Settings — everything can be changed later', 40, INK, bold=True)
    # left: year & terms
    rrect(d, [x0, y0 + 70, x0 + 740, y0 + 400], 22, fill=WHITE, outline=CREAM3, width=2)
    text(d, (x0 + 32, y0 + 102), 'Academic year & terms', 30, INK, bold=True)
    yy = y0 + 164
    for t, dates, cur in [('Term 1', 'Sep 8 – Dec 18', True), ('Term 2', 'Jan 12 – Apr 9', False), ('Term 3', 'Apr 28 – Jul 24', False)]:
        rrect(d, [x0 + 32, yy, x0 + 708, yy + 62], 16, fill=GREEN_PALE2 if cur else CREAM, outline=GREEN_PALE if cur else CREAM3, width=2)
        text(d, (x0 + 56, yy + 13), f'{t}   {dates}', 26, INK, bold=cur)
        if cur:
            chip(d, x0 + 552, yy + 7, 'current', fill=GREEN, size=21, pad_x=16, pad_y=8)
        yy += 76
    # right: classes & subjects (all chips constrained inside the card)
    rx0 = x0 + 790
    rrect(d, [rx0, y0 + 70, x1, y0 + 400], 22, fill=WHITE, outline=CREAM3, width=2)
    text(d, (rx0 + 32, y0 + 102), 'Classes & subjects', 30, INK, bold=True)
    cx, cy = rx0 + 32, y0 + 168
    for c in ['KG 1', 'KG 2', 'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6', 'JHS 1', 'JHS 2', 'JHS 3']:
        w = chip(d, cx, cy, c, fill=CREAM, tcolor=INK, size=21, pad_x=16, pad_y=9, bold=True)
        cx = w + 12
        if cx > x1 - 150:
            cx = rx0 + 32; cy += 60
    cy += 76
    cx = rx0 + 32
    for sname in ['English', 'Mathematics', 'Science', 'History', 'Computing']:
        w = chip(d, cx, cy, sname, fill=GOLD_PALE, tcolor=GOLD_D, size=21, pad_x=16, pad_y=9, bold=True)
        cx = w + 12
        if cx > x1 - 190:
            cx = rx0 + 32; cy += 60
    # staff strip — two compact rows, fully inside the window
    rrect(d, [x0, y0 + 434, x1, y0 + 706], 22, fill=WHITE, outline=CREAM3, width=2)
    text(d, (x0 + 32, y0 + 464), 'Staff — tap “Classes & subjects” to say who teaches what', 30, INK, bold=True)
    ry = y0 + 536
    for name, role, teach in [
        ('Mr. Mensah', 'Teacher', 'Teaches Basic 4: English, Maths · Basic 5: English'),
        ('Mrs. Owusu', 'Headteacher', 'Class teacher: JHS 3'),
    ]:
        person(d, x0 + 80, ry + 28, 30, fill=CREAM2)
        text(d, (x0 + 136, ry - 4), name, 28, INK, bold=True)
        chip(d, x0 + 380, ry, role, fill=CREAM, tcolor=ZINC, size=21, pad_x=15, pad_y=7)
        text(d, (x0 + 136, ry + 40), teach, 24, ZINC)
        chip(d, x1 - 310, ry + 2, 'Classes & subjects', fill=GREEN, size=21, pad_x=17, pad_y=10)
        ry += 96
    watermark(d)
    save(img, 's05_setup.png')

def s06_students():
    img, d = bg()
    section_tag(d, 5, 'Admissions — pupils in, in minutes')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    text(d, (x0, y0 - 8), 'Students', 40, INK, bold=True)
    bx = x1 - 700
    for lab, kind in [('Import from Excel', 'ghost'), ('Promote', 'ghost'), ('Add student', 'primary')]:
        w = button(d, bx, y0 - 24, lab, kind, size=24, h=64)
        bx += w + 16
    rrect(d, [x0, y0 + 90, x0 + 700, y0 + 158], 16, fill=CREAM)
    text(d, (x0 + 26, y0 + 108), 'Search name, index number, guardian or phone…', 26, ZINC_L)
    chip(d, x0 + 740, y0 + 96, 'All classes ▾', fill=WHITE, tcolor=INK, size=25, pad_x=22, pad_y=12)
    # table
    ty = y0 + 210
    cols = [(x0 + 20, 'Student'), (x0 + 760, 'Index no.'), (x0 + 1080, 'Class'), (x0 + 1380, 'Status')]
    for cxp, c in cols:
        text(d, (cxp, ty), c, 26, ZINC, bold=True)
    d.line([x0, ty + 48, x1, ty + 48], fill=CREAM2, width=3)
    ty += 70
    rows = [
        ('Ama Serwaa Mensah', 'SBS-014', 'Basic 4', 'Completed', GREEN),
        ('Kofi Asante Boateng', 'SBS-015', 'Basic 4', 'Completed', GREEN),
        ('Efua Adjei', 'SBS-016', 'Basic 3', 'Completed', GREEN),
        ('Yaw Osei', 'SBS-017', 'JHS 2', 'Completed', GREEN),
        ('Abena Darko', 'SBS-018', 'KG 2', 'Not enrolled', GOLD_D),
    ]
    for name, idx, cls, st, c in rows:
        person(d, x0 + 60, ty + 34, 28, fill=CREAM2)
        text(d, (x0 + 110, ty + 12), name, 30, INK, bold=True)
        text(d, (x0 + 760, ty + 12), idx, 28, ZINC)
        text(d, (x0 + 1080, ty + 12), cls, 28, ZINC)
        chip(d, x0 + 1380, ty + 4, st, fill=GREEN_PALE2 if c == GREEN else GOLD_PALE, tcolor=c, size=23, pad_x=18, pad_y=8)
        d.line([x0, ty + 78, x1, ty + 78], fill=CREAM, width=2)
        ty += 96
    text(d, (x0 + 20, ty + 26), '110 students · Promote moves the whole school up a class at year end', 27, ZINC)
    watermark(d)
    save(img, 's06_students.png')

def s07_results():
    img, d = bg()
    section_tag(d, 6, 'Exam scores — totals & grades compute themselves')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    text(d, (x0, y0 - 8), 'Results — Basic 4 · English Language · Term 1', 40, INK, bold=True)
    chip(d, x1 - 400, y0 - 16, '✓ Saved on this device', fill=GREEN_PALE2, tcolor=GREEN_D, size=25, pad_x=22, pad_y=12)
    ty = y0 + 110
    cols = [(x0 + 20, 'Student'), (x0 + 760, 'Class /20'), (x0 + 1020, 'Exam /50'), (x0 + 1280, 'Total /70'), (x0 + 1530, 'Grade')]
    for cxp, c in cols:
        text(d, (cxp, ty), c, 26, ZINC, bold=True)
    d.line([x0, ty + 48, x1, ty + 48], fill=CREAM2, width=3)
    ty += 74
    rows = [
        ('Ama Serwaa Mensah', '17', '41', '58', '1', GREEN),
        ('Kofi Asante Boateng', '14', '36', '50', '2', GREEN),
        ('Akosua Frimpong', '12', '28', '40', '4', GOLD_D),
        ('Kwabena Owusu', '9', '17', '26', '7', RED),
    ]
    for name, cs, es, tot, gr, c in rows:
        text(d, (x0 + 20, ty + 12), name, 30, INK, bold=True)
        for vx, val in [(x0 + 760, cs), (x0 + 1020, es)]:
            rrect(d, [vx, ty, vx + 180, ty + 58], 12, fill=WHITE, outline=CREAM3, width=3)
            text(d, (vx + 90, ty + 12), val, 28, INK, anchor='ma')
        text(d, (x0 + 1280, ty + 12), tot, 28, INK, bold=True)
        chip(d, x0 + 1530, ty + 2, gr, fill=GREEN_PALE2 if c == GREEN else (GOLD_PALE if c == GOLD_D else RED_PALE), tcolor=c, size=26, pad_x=24, pad_y=8)
        d.line([x0, ty + 78, x1, ty + 78], fill=CREAM, width=2)
        ty += 96
    button(d, x0 + 20, ty + 30, 'Suggest comments', 'ghost', size=25, h=70)
    button(d, x0 + 380, ty + 30, 'Lock term & prepare report cards', 'primary', size=25, h=70)
    text(d, (x0 + 20, ty + 130), 'BECE-style grading · class positions calculated automatically', 27, ZINC)
    watermark(d)
    save(img, 's07_results.png')

def s08_reportcard():
    img, d = bg()
    section_tag(d, 7, 'Report cards — print, PDF, or share on WhatsApp')
    # paper
    px, py, pw, ph = 330, 132, 1260, 786
    rrect(d, [px + 14, py + 16, px + pw + 14, py + ph + 16], 18, fill='#efe7d6')
    rrect(d, [px, py, px + pw, py + ph], 18, fill=WHITE, outline=CREAM3, width=2)
    text(d, (px + pw // 2, py + 46), 'SUNRISE BASIC SCHOOL', 40, GREEN_D, bold=True, anchor='mm')
    text(d, (px + pw // 2, py + 100), 'Motto: Knowledge is light · TERMINAL REPORT · Term 1, 2026/2027', 26, ZINC, anchor='mm')
    d.line([px + 60, py + 140, px + pw - 60, py + 140], fill=GOLD, width=4)
    person(d, px + 110, py + 220, 42, fill=CREAM2)
    text(d, (px + 180, py + 180), 'Ama Serwaa Mensah', 42, INK, bold=True)
    text(d, (px + 180, py + 240), 'Basic 4 · Index SBS-014', 28, ZINC)
    chip(d, px + pw - 480, py + 186, 'Position 3rd of 28', fill=GOLD_PALE, tcolor=GOLD_D, size=28, pad_x=26, pad_y=14)
    chip(d, px + pw - 480, py + 262, 'Avg 72.4% · Attendance 58/60', fill=GREEN_PALE2, tcolor=GREEN_D, size=24, pad_x=22, pad_y=11)
    ty = py + 330
    heads = [(px + 60, 'Subject'), (px + 640, 'Class'), (px + 800, 'Exam'), (px + 960, 'Total'), (px + 1090, 'Grade')]
    for hx, hh in heads:
        text(d, (hx, ty), hh, 25, ZINC, bold=True)
    d.line([px + 60, ty + 44, px + pw - 60, ty + 44], fill=CREAM2, width=2)
    ty += 62
    for s, c, e, t, g in [('English Language', '17', '41', '58', '1'), ('Mathematics', '15', '38', '53', '2'), ('Science', '13', '30', '43', '3'), ('Social Studies', '16', '35', '51', '2')]:
        text(d, (px + 60, ty), s, 28, INK, bold=True)
        for hx, v in [(px + 640, c), (px + 800, e), (px + 960, t), (px + 1090, g)]:
            text(d, (hx, ty), v, 28, INK)
        ty += 56
    rrect(d, [px + 60, ty + 16, px + pw - 60, ty + 130], 16, fill=CREAM)
    text(d, (px + 90, ty + 40), '“A very steady term. Keep reading every day.” — Class Teacher', 27, INK)
    text(d, (px + pw - 560, ty + 152), 'Headteacher’s Signature  ______________', 25, ZINC)
    button(d, px, py + ph + 30, 'Print / Save as PDF', 'primary', size=26, h=70)
    button(d, px + 400, py + ph + 30, 'Share on WhatsApp', 'gold', size=26, h=70)
    watermark(d)
    save(img, 's08_reportcard.png')

def s09_attendance():
    img, d = bg()
    section_tag(d, 8, 'Attendance — the register in seconds')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    text(d, (x0, y0 - 8), 'Attendance — Basic 4 · Today', 40, INK, bold=True)
    bx = x1 - 560
    w = button(d, bx, y0 - 24, 'All present', 'primary', size=24, h=64)
    chip(d, bx + w + 20, y0 - 18, 'Rate today 96%', fill=GREEN_PALE2, tcolor=GREEN_D, size=24, pad_x=20, pad_y=12)
    ty = y0 + 120
    for name, mark in [('Ama Serwaa Mensah', 'P'), ('Kofi Asante Boateng', 'P'), ('Akosua Frimpong', 'L'), ('Kwabena Owusu', 'A'), ('Efua Adjei', 'P')]:
        text(d, (x0 + 20, ty + 14), name, 30, INK, bold=True)
        ox = x1 - 760
        for code, lab, on, c, pale in [('P', 'Present', mark == 'P', GREEN, GREEN_PALE2), ('L', 'Late', mark == 'L', GOLD_D, GOLD_PALE), ('A', 'Absent', mark == 'A', RED, RED_PALE), ('E', 'Excused', False, ZINC, CREAM)]:
            fill = pale if on else WHITE
            outl = c if on else CREAM3
            wd = d.textlength(lab, font=F(24, True)) + 44
            rrect(d, [ox, ty + 2, ox + wd, ty + 62], 30, fill=fill, outline=outl, width=3)
            text(d, (ox + 22, ty + 14), lab, 24, c if on else ZINC_L, bold=True)
            ox += wd + 16
        d.line([x0, ty + 84, x1, ty + 84], fill=CREAM, width=2)
        ty += 104
    text(d, (x0 + 20, ty + 26), 'One tap marks the whole class · works with no internet · term totals feed the report card', 27, ZINC)
    watermark(d)
    save(img, 's09_attendance.png')

def s10_fees():
    img, d = bg()
    section_tag(d, 9, 'Fees — who paid, who is owing')
    x0, y0, x1, y1 = window(d, 120, 150, 1680, 830)
    text(d, (x0, y0 - 8), 'Fees — Term 1', 40, INK, bold=True)
    f24 = F(24, True)
    bw = d.textlength('Record payment', font=f24) + 64
    button(d, x1 - 40 - 260 - bw - 20, y0 - 24, 'Record payment', 'primary', size=24, h=64)
    chip(d, x1 - 40 - 240, y0 - 18, 'MoMo · Cash · Bank', fill=GOLD_PALE, tcolor=GOLD_D, size=23, pad_x=18, pad_y=12)
    # summary cards row
    sy = y0 + 90
    for i, (lab, val, c, pale) in enumerate([('Billed this term', 'GH₵ 150,000', INK, CREAM), ('Paid', 'GH₵ 121,000', GREEN_D, GREEN_PALE2), ('Outstanding', 'GH₵ 29,000', GOLD_D, GOLD_PALE)]):
        bx0 = x0 + i * 550
        rrect(d, [bx0, sy, bx0 + 510, sy + 130], 18, fill=pale, outline=CREAM3, width=2)
        text(d, (bx0 + 28, sy + 20), lab, 25, ZINC, bold=True)
        text(d, (bx0 + 28, sy + 62), val, 36, c, bold=True)
    # table
    ty = y0 + 276
    cols = [(x0 + 10, 'Student'), (x0 + 660, 'Billed'), (x0 + 930, 'Paid'), (x0 + 1200, 'Balance'), (x0 + 1440, 'Status')]
    for cxp, c in cols:
        text(d, (cxp, ty), c, 25, ZINC, bold=True)
    d.line([x0, ty + 44, x1, ty + 44], fill=CREAM2, width=3)
    ty += 66
    rows = [
        ('Ama Serwaa Mensah', '150,000', '150,000', '—', 'Fully paid', GREEN),
        ('Kofi Asante Boateng', '150,000', '150,000', '—', 'Fully paid', GREEN),
        ('Akosua Frimpong', '150,000', '100,000', '50,000', 'Owing', GOLD_D),
        ('Kwabena Owusu', '150,000', '—', '150,000', 'Owing', GOLD_D),
    ]
    for name, b, p_, bal, st, c in rows:
        text(d, (x0 + 10, ty + 10), name, 29, INK, bold=True)
        text(d, (x0 + 660, ty + 10), b, 27, ZINC)
        text(d, (x0 + 930, ty + 10), p_, 27, GREEN_D if p_ != '—' else ZINC_L, bold=True)
        text(d, (x0 + 1200, ty + 10), bal, 27, GOLD_D if bal != '—' else ZINC_L, bold=True)
        chip(d, x0 + 1440, ty + 2, st, fill=GREEN_PALE2 if c == GREEN else GOLD_PALE, tcolor=c, size=22, pad_x=16, pad_y=8)
        d.line([x0, ty + 72, x1, ty + 72], fill=CREAM, width=2)
        ty += 88
    text(d, (x0 + 10, ty + 18), 'Receipts print in one tap · balances appear on the report card', 26, ZINC)
    watermark(d)
    save(img, 's10_fees.png')

def s11_sync_real():
    img, d = bg()
    section_tag(d, 10, 'Works offline — then syncs itself')
    rrect(d, [200, 180, 1720, 262], 20, fill=GOLD_PALE, outline='#f3da95', width=2)
    text(d, (230, 204), 'No internet? Keep working — changes save on this device and sync later', 30, GOLD_D, bold=True)

    def device(x, y, w, h, label, status, scolor):
        rrect(d, [x + 10, y + 12, x + w + 10, y + h + 12], 20, fill='#efe7d6')
        rrect(d, [x, y, x + w, y + h], 20, fill=WHITE, outline=CREAM3, width=3)
        rrect(d, [x + 20, y + 20, x + w - 20, y + h - 118], 12, fill=CREAM)
        text(d, (x + w / 2, y + h - 92), label, 27, INK, bold=True, anchor='mm')
        text(d, (x + w / 2, y + h - 44), status, 23, scolor, anchor='mm')
        return x + w / 2

    c1 = device(170, 320, 470, 330, 'Office computer', 'offline — still working ✓', GOLD_D)
    c2 = device(760, 350, 330, 330, 'Headteacher’s phone', 'synced ✓', GREEN_D)
    c3 = device(1210, 350, 330, 330, 'Accountant’s phone', 'synced ✓', GREEN_D)

    # server pill, centered lower-left
    rrect(d, [330, 740, 1180, 890], 60, fill=GREEN_PALE2, outline=GREEN_PALE, width=3)
    text(d, (755, 782), 'METPORTAL server', 34, GREEN_D, bold=True, anchor='mm')
    text(d, (755, 838), 'every change from every device, merged safely', 24, ZINC, anchor='mm')
    # arrows straight from each device down to the pill
    for ax0, ay0, ax1, ay1 in [(c1, 665, 560, 728), (c2, 695, 780, 728), (c3, 695, 990, 728)]:
        d.line([ax0, ay0, ax1, ay1], fill=GOLD, width=8)
        d.polygon([(ax1, ay1), (ax1 - 24, ay1 - 4), (ax1 - 10, ay1 - 24)], fill=GOLD)
    # safety net card, clear of everything
    rrect(d, [1300, 676, 1810, 934], 22, fill=WHITE, outline=CREAM3, width=2)
    text(d, (1336, 708), 'Automatic safety net', 30, INK, bold=True)
    text(d, (1336, 764), 'Weekly server backups of the', 25, ZINC)
    text(d, (1336, 804), 'whole school — and schools can', 25, ZINC)
    text(d, (1336, 844), 'restore themselves in one tap.', 25, ZINC)
    watermark(d)
    save(img, 's11_sync.png')

def s12_checker():
    img, d = bg()
    section_tag(d, 11, 'Parents check results — no account needed')
    # phone
    px, py, pw, ph = 240, 170, 620, 830
    rrect(d, [px + 12, py + 14, px + pw + 12, py + ph + 14], 44, fill='#efe7d6')
    rrect(d, [px, py, px + pw, py + ph], 44, fill=WHITE, outline=CREAM3, width=3)
    rrect(d, [px + pw // 2 - 90, py + 22, px + pw // 2 + 90, py + 52], 15, fill=CREAM3)
    logo(d, px + 50, py + 84, 38)
    text(d, (px + 50, py + 180), 'Check exam results', 44, INK, bold=True)
    yy = field(d, px + 50, py + 260, pw - 100, 'School', 'Sunrise Basic School ▾', h=76)
    yy = field(d, px + 50, yy + 26, pw - 100, 'Index no.', 'SBS-014', h=76)
    yy = field(d, px + 50, yy + 26, pw - 100, 'Date of birth', '12/05/2016', h=76)
    button(d, px + 50, yy + 36, 'Check result', 'primary', size=28, h=80)
    # result on the right
    rx, ry = 1000, 300
    rrect(d, [rx + 12, ry + 14, rx + 720, ry + 560], 26, fill='#efe7d6')
    rrect(d, [rx, ry, rx + 708, ry + 546], 26, fill=WHITE, outline=CREAM3, width=2)
    text(d, (rx + 354, ry + 54), 'Ama Serwaa Mensah', 44, INK, bold=True, anchor='mm')
    text(d, (rx + 354, ry + 116), 'Basic 4 · Term 1, 2026/2027', 28, ZINC, anchor='mm')
    rrect(d, [rx + 60, ry + 180, rx + 330, ry + 360], 20, fill=GOLD_PALE, outline='#f3da95', width=2)
    text(d, (rx + 195, ry + 236), 'Position', 26, ZINC, anchor='mm')
    text(d, (rx + 195, ry + 300), '3rd of 28', 42, GOLD_D, bold=True, anchor='mm')
    rrect(d, [rx + 378, ry + 180, rx + 648, ry + 360], 20, fill=GREEN_PALE2, outline=GREEN_PALE, width=2)
    text(d, (rx + 513, ry + 236), 'Average', 26, ZINC, anchor='mm')
    text(d, (rx + 513, ry + 300), '72.4%', 42, GREEN_D, bold=True, anchor='mm')
    text(d, (rx + 354, ry + 440), '“A very steady term. Keep reading every day.”', 26, ZINC, anchor='mm')
    chip(d, rx + 170, ry + 606, 'Any phone · no account needed', fill=GREEN, size=27, pad_x=30, pad_y=16)
    text(d, (rx, 200), 'The school switches the checker on —', 32, INK, bold=True)
    text(d, (rx, 246), 'parents see the result straight away.', 32, INK, bold=True)
    watermark(d)
    save(img, 's12_checker.png')

def s13_outro():
    img, d = bg()
    logo(d, W // 2 - 330, 230, 92)
    d.rectangle([W // 2 - 330, 396, W // 2 + 330, 408], fill=GOLD)
    text(d, (W // 2, 490), 'Results · Report cards · Fees · Attendance', 44, INK, bold=True, anchor='mm')
    text(d, (W // 2, 580), '14-day free trial · GH₵100/month for the whole school', 38, ZINC, anchor='mm')
    text(d, (W // 2, 650), 'MoMo: 0541122652 · FREDRICK OFORI METTLE', 32, ZINC, anchor='mm')
    rrect(d, [W // 2 - 500, 730, W // 2 + 500, 850], 26, fill=GREEN)
    text(d, (W // 2, 790), 'Start today:  metportal.vercel.app', 42, WHITE, bold=True, anchor='mm')
    flag(d, W // 2 - 60, 900, 120)
    watermark(d)
    save(img, 's13_outro.png')

if __name__ == '__main__':
    s01_title(); s02_landing(); s03_signin(); s04_dashboard(); s05_setup()
    s06_students(); s07_results(); s08_reportcard(); s09_attendance()
    s10_fees(); s11_sync_real(); s12_checker(); s13_outro()
    print('done:', OUT)
