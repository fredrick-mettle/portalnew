#!/usr/bin/env python3
"""Render public/og-image.png (1200x630) — the card WhatsApp/Facebook show when
metportal.vercel.app is shared. Same design tokens as the app and the demo video."""
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
GREEN_D = '#196340'; GREEN = '#1f7d4e'; GREEN_PALE2 = '#f0faf4'
GOLD = '#e6a93a'; GOLD_PALE = '#f9edcc'
CREAM = '#faf7f0'; INK = '#27272a'; ZINC = '#71717a'; WHITE = '#ffffff'
FDIR = '/usr/share/fonts/truetype/dejavu'
def F(s, b=False): return ImageFont.truetype(os.path.join(FDIR, 'DejaVuSans-Bold.ttf' if b else 'DejaVuSans.ttf'), s)

img = Image.new('RGB', (W, H), CREAM)
d = ImageDraw.Draw(img)
d.ellipse([W - 420, -260, W + 180, 340], fill=GREEN_PALE2)
d.ellipse([-220, H - 300, 260, H + 180], fill=GOLD_PALE)

# logo
s = 92
x, y = 80, 92
d.rounded_rectangle([x, y, x + s, y + s], 24, fill=GREEN)
d.text((x + s / 2, y + s / 2), 'M', font=F(56, True), fill=WHITE, anchor='mm')
d.text((x + s + 26, y + s / 2), 'METPORTAL', font=F(72, True), fill=GREEN_D, anchor='lm')
d.rounded_rectangle([80, 224, 760, 234], 5, fill=GOLD)

d.text((80, 276), 'School records for basic schools in Ghana', font=F(40, True), fill=INK)
d.text((80, 350), 'Results · Report cards · Fees · Attendance', font=F(30), fill=ZINC)
d.text((80, 402), 'Works offline · Parents check results free', font=F(30), fill=ZINC)

d.rounded_rectangle([80, 480, 560, 566], 22, fill=GREEN)
d.text((320, 523), 'metportal.vercel.app', font=F(34, True), fill=WHITE, anchor='mm')
d.text((610, 523), '14-day free trial · GH₵100/month', font=F(26, True), fill='#be6f18', anchor='lm')

out = os.path.join(os.path.dirname(__file__), '..', 'public', 'og-image.png')
img.save(out)
print('wrote', os.path.abspath(out))
