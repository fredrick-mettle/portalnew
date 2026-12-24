#!/usr/bin/env python3
"""Assemble the METPORTAL walkthrough video.

Inputs : build/demo-video/scenes/*.png  (from render_scenes.py)
         build/demo-video/audio/segment{1..7}.mp3  (TTS narration)
Output : build/demo-video/metportal-walkthrough.mp4

Each scene becomes a slow-zoom clip; clip durations are derived from the real
narration audio lengths so voice and picture stay in step. Scenes fade through
the brand cream colour; the narration segments are concatenated with short
gaps and the outro holds a beat longer than its words.
"""
import os
import subprocess
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
BASE = os.path.join(ROOT, 'build', 'demo-video')
SCENES = os.path.join(BASE, 'scenes')
AUDIO = os.path.join(BASE, 'audio')
CLIPS = os.path.join(BASE, 'clips')
os.makedirs(CLIPS, exist_ok=True)

W, H, FPS = 1280, 720, 30
CREAM = '0xfaf7f0'

SEGMENTS = [
    # (audio file, [scene files])
    ('segment1.mp3', ['s01_title.png', 's02_landing.png']),
    ('segment2.mp3', ['s03_signin.png', 's04_dashboard.png']),
    ('segment3.mp3', ['s05_setup.png', 's06_students.png']),
    ('segment4.mp3', ['s07_results.png', 's08_reportcard.png']),
    ('segment5.mp3', ['s09_attendance.png', 's10_fees.png']),
    ('segment6.mp3', ['s11_sync.png']),
    ('segment7.mp3', ['s12_checker.png', 's13_outro.png']),
]

def dur_of(path):
    out = subprocess.run([FF, '-i', path], capture_output=True, text=True).stderr
    import re
    m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', out)
    h, mnt, sec = int(m.group(1)), int(m.group(2)), float(m.group(3))
    return h * 3600 + mnt * 60 + sec

def run(args):
    r = subprocess.run([FF, *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:])

def make_clip(scene_png, out, seconds, zoom_in=True):
    frames = max(2, int(round(seconds * FPS)))
    # gentle zoom from 100% -> ~108% (or reverse), pan centred
    if zoom_in:
        z = f"min(1+0.08*on/{frames},1.08)"
    else:
        z = f"max(1.08-0.08*on/{frames},1.0)"
    vf = (
        f"scale=2560:1440,zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
        f":d={frames}:s={W}x{H}:fps={FPS},"
        f"fade=t=in:st=0:d=0.45:color={CREAM},"
        f"fade=t=out:st={max(0, seconds - 0.45):.2f}:d=0.45:color={CREAM},"
        f"format=yuv420p"
    )
    run(['-y', '-loop', '1', '-i', scene_png, '-t', f'{seconds:.3f}',
         '-filter_complex', vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
         '-pix_fmt', 'yuv420p', '-profile:v', 'high', out])

def main():
    gap = 0.4          # silence between narration segments
    lead = 0.6         # cream hold before the first words
    tail = 1.6         # outro hold after the last words

    clip_files = []
    seg_plan = []      # (audio_path, start_time)
    t = lead
    n = 0
    for seg_audio, scenes in SEGMENTS:
        apath = os.path.join(AUDIO, seg_audio)
        a_dur = dur_of(apath)
        extra = lead if seg_audio == 'segment1.mp3' else 0.0
        extra += tail if seg_audio == 'segment7.mp3' else 0.0
        total = a_dur + gap + extra
        per = total / len(scenes)
        # first scene of segment1 gets the lead added, last of segment7 the tail
        for i, sc in enumerate(scenes):
            d = per
            if seg_audio == 'segment1.mp3' and i == 0:
                d += lead * (len(scenes) - 1) / len(scenes)  # keep sum exact
            n += 1
            out = os.path.join(CLIPS, f'clip{n:02d}.mp4')
            make_clip(os.path.join(SCENES, sc), out, d, zoom_in=(n % 2 == 1))
            clip_files.append(out)
        seg_plan.append((apath, t))
        t += a_dur + gap + (tail if seg_audio == 'segment7.mp3' else 0.0)

    # concat video clips
    listfile = os.path.join(CLIPS, 'list.txt')
    with open(listfile, 'w') as f:
        for c in clip_files:
            f.write(f"file '{c}'\n")
    video = os.path.join(CLIPS, 'video_only.mp4')
    run(['-y', '-f', 'concat', '-safe', '0', '-i', listfile, '-c', 'copy', video])

    # build narration track: place each segment at its start time on a silent bed
    total_dur = dur_of(video)
    inputs = []
    for apath, _ in seg_plan:
        inputs += ['-i', apath]
    filters = [f"anullsrc=r=44100:cl=stereo,atrim=0:{total_dur:.3f}[bed]"]
    mixes = '[bed]'
    for i, (_, start_at) in enumerate(seg_plan):
        ms = int(start_at * 1000)
        filters.append(f"[{i}:a]aresample=44100,adelay={ms}|{ms},volume=1.0[s{i}]")
        mixes += f"[s{i}]"
    filters.append(f"{mixes}amix=inputs={len(seg_plan) + 1}:duration=first:normalize=0,"
                   f"afade=t=out:st={total_dur - 1.2:.3f}:d=1.2[aout]")
    narr = os.path.join(CLIPS, 'narration.m4a')
    run(['-y', *inputs, '-filter_complex', ';'.join(filters), '-map', '[aout]',
         '-c:a', 'aac', '-b:a', '160k', narr])

    out = os.path.join(BASE, 'metportal-walkthrough.mp4')
    run(['-y', '-i', video, '-i', narr, '-map', '0:v', '-map', '1:a',
         '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', out])
    print('done ->', out, f'({dur_of(out):.1f}s)')

if __name__ == '__main__':
    main()
