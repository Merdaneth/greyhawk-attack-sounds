"""Build a private, compact sound pack from Philip's existing licensed library."""
import argparse
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ID = 'greyhawk-attack-sounds'

def build(source):
    groups = {}
    def numbered(key, label, directory, prefix):
        files = sorted((source / directory).glob(f'{prefix}_*.mp3'))
        files = [p for p in files if re.fullmatch(re.escape(prefix)+r'_\d+\.mp3', p.name)]
        groups[key] = (label, files)
    def named(key, label, directory, *names):
        groups[key] = (label, [source / directory / name for name in names])
    for key, label, prefix in [
        ('bow','Bow','bow'), ('axe','Axe','axe'), ('rapier','Light blade / thrust','rapier'),
        ('slash','Sword / slash','slash'), ('staff','Blunt weapon / staff','staff'),
        ('unarmed','Unarmed strike','unarmed_strike'), ('claw','Claw','insect_claw')]:
        numbered(key,label,'attacks',prefix)
    named('bite','Bite / snap','attacks','fragment_crocodile_snap.mp3')
    numbered('thrown-axe','Thrown axe · override pool','attacks','axe_throw_woosh')
    named('crossbow','Crossbow · bow fallback','attacks','bow_1.mp3','bow_2.mp3','bow_3.mp3')
    for key,label,prefix in [
        ('fire-bolt','Fire Bolt / fire ray','firebolt'), ('abjuration','Abjuration / protection','abjuration'),
        ('conjuration','Conjuration / summoning','conjuration'), ('divination','Divination','divination'),
        ('enchantment','Enchantment / psychic','enchantment'), ('evocation','Evocation / force','evocation'),
        ('illusion','Illusion','illusion'), ('necromancy','Necromancy','necromancy'),
        ('transmutation','Transmutation','transmutation')]:
        numbered(key,label,'spells',prefix)
    groups['necromancy'][1].append(source/'spells'/'necromany_3.mp3')
    named('eldritch-blast','Eldritch Blast','spells','eldritch_blast.mp3')
    named('magic-missile','Magic Missile','spells','magic_missile.mp3')
    named('fireball','Fireball / explosion','spells','fireball.mp3')
    named('fire','Fire / breath','spells','burning_hands.mp3','Flame Thrower.mp3','wall_of_fire.mp3')
    named('cold','Cold / ice','spells','ray_of_frost.mp3','Freeze Spell.mp3','Ice Spell 4.mp3')
    named('lightning','Lightning / electricity','spells',*[f'Electric Spell {i}.mp3' for i in [2,3,5,6,7,8]])
    named('healing','Healing / restoration','spells','cure_wounds.mp3','Purification Spell.mp3')
    named('radiant','Radiant · purification fallback','spells','Purification Spell.mp3')
    named('thunder','Thunder · magic impact fallback','spells','Magic Spell Strike 02.mp3','Magic Spell Strike 03.mp3')
    named('acid','Acid / poison · injection fallback','attacks','18455 reptile poison inject-full.mp3')
    named('toll-the-dead','Toll the Dead','spells','toll_the_dead.mp3')
    named('laughter',"Tasha's Hideous Laughter",'spells','tashas_hideous_laughter.mp3')

    catalog, provenance, outputs = {}, [], {}
    sound_dir = ROOT/'sounds'
    sound_dir.mkdir(exist_ok=True)
    for key, (label, files) in groups.items():
        if not files:
            raise RuntimeError(f'No source files for {key}')
        paths = []
        for file in files:
            if not file.is_file():
                raise FileNotFoundError(file)
            if file not in outputs:
                filename = re.sub(r'[^a-z0-9]+','-',file.stem.lower()).strip('-')+'.ogg'
                target = sound_dir/filename
                # Remove leading silence, limit duration, normalize loudness, fade cut tails.
                subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(file),
                    '-af','silenceremove=start_periods=1:start_duration=0.01:start_threshold=-48dB,atrim=duration=3,asetpts=PTS-STARTPTS,loudnorm=I=-20:TP=-3:LRA=7,afade=t=out:st=2.8:d=0.2',
                    '-ar','44100','-ac','1','-c:a','libvorbis','-q:a','4',str(target)],check=True)
                duration = float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(target)]))
                if not 0.05 <= duration <= 3.05:
                    raise RuntimeError(f'Invalid processed duration: {target}: {duration}')
                outputs[file] = f'{ID}-audio/{filename}'
                provenance.append({'output':filename,'source':str(file.relative_to(source)).replace('\\','/'),'duration':round(duration,3),'bytes':target.stat().st_size})
            paths.append(outputs[file])
        catalog[key] = {'label':label,'files':paths}
    (sound_dir/'catalog.json').write_text(json.dumps(catalog,indent=2)+'\n',encoding='utf-8')
    (sound_dir/'provenance.json').write_text(json.dumps({'notice':'Private assets from the user library. Original licenses continue to apply. Do not publish these audio files in a public repository.','files':provenance},indent=2)+'\n',encoding='utf-8')
    print(f'{len(catalog)} pools; {len(outputs)} unique sounds; {sum(p["bytes"] for p in provenance):,} bytes audio')
    return catalog

def package(public_only=False):
    dist = ROOT.parent/'dist'
    dist.mkdir(exist_ok=True)
    # Explicit public package allowlist: audio and local provenance never enter a release.
    with ZipFile(dist/f'{ID}.zip','w',ZIP_DEFLATED) as archive:
        for name in ['module.json','LICENSE','README.md','REFERENCES.txt','sounds/catalog.json']:
            archive.write(ROOT/name,name)
        for folder in ['scripts','styles']:
            for path in (ROOT/folder).rglob('*'):
                if path.is_file(): archive.write(path,path.relative_to(ROOT))
    print(dist/f'{ID}.zip')
    if not public_only:
        with ZipFile(dist/f'{ID}-private-audio.zip','w',ZIP_DEFLATED) as archive:
            for path in sorted((ROOT/'sounds').glob('*.ogg')):
                archive.write(path,Path(f'{ID}-audio')/path.name)
            archive.write(ROOT/'sounds/provenance.json',Path(f'{ID}-audio')/'provenance.json')
        print(dist/f'{ID}-private-audio.zip')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,default=Path('J:/FoundryVTT/Data/imports/soundscapes'))
    parser.add_argument('--public-only',action='store_true',help='Package public code from the existing catalog without accessing any audio.')
    args = parser.parse_args()
    if not args.public_only:
        build(args.source)
    package(public_only=args.public_only)
