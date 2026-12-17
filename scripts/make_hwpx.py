"""예선기획안.html → 한글(HWPX) 파일.

한컴오피스 한글(Mac)에 들어 있는 빈 서식 Normal.hwtx를 바탕으로 본문(section0.xml)과
글자·문단·테두리 모양을 새로 써 넣는다. 그림 2개는 BinData로 넣는다.
사용법: python3 -I scripts/make_hwpx.py
"""
import html, os, re, shutil, struct, zipfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / '기획안' / '예선기획안.html'
OUT = ROOT / '기획안' / '반딧불이_밤소리예산_예선기획안.hwpx'
TEMPLATE = Path('/Applications/Hancom Office HWP.app/Contents/Resources/Hnc/Shared/HwpTemplate/Doc/ko-KR/Normal.hwtx')
PREVIEW = ROOT / '기획안' / '페이지이미지' / '반딧불이_기획안_1쪽.png'

# 쪽: Letter(8.5×11in), 여백 위아래 0.8in · 좌우 1in (HWPUNIT = 1/7200in)
PAGE_W, PAGE_H = 61200, 79200
M_LR, M_TB = 7200, 5760
TEXT_W = PAGE_W - 2 * M_LR

# ───────────── 글자 모양 (id 7부터) ─────────────
CHAR = {}          # (size, bold, color, shade) → id
CHAR_XML = []


def char_id(size=11, bold=False, color='#000000', shade='none'):
    key = (size, bold, color, shade)
    if key not in CHAR:
        cid = 7 + len(CHAR)
        CHAR[key] = cid
        seven = 'hangul="{0}" latin="{0}" hanja="{0}" japanese="{0}" other="{0}" symbol="{0}" user="{0}"'
        CHAR_XML.append(
            f'<hh:charPr id="{cid}" height="{int(round(size * 100))}" textColor="{color}" shadeColor="{shade}" '
            f'useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">'
            f'<hh:fontRef {seven.format(0)}/><hh:ratio {seven.format(100)}/><hh:spacing {seven.format(0)}/>'
            f'<hh:relSz {seven.format(100)}/><hh:offset {seven.format(0)}/>'
            + ('<hh:bold/>' if bold else '') +
            '<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/>'
            '<hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>')
    return CHAR[key]


# ───────────── 문단 모양 (id 20부터) ─────────────
PARA = {}
PARA_XML = []


def para_id(align='JUSTIFY', line=150, prev=0, nxt=0, left=0, indent=0, keep_next=False):
    key = (align, line, prev, nxt, left, indent, keep_next)
    if key not in PARA:
        pid = 20 + len(PARA)
        PARA[key] = pid
        margin = (f'<hh:margin><hc:intent value="{indent}" unit="HWPUNIT"/><hc:left value="{left}" unit="HWPUNIT"/>'
                  f'<hc:right value="0" unit="HWPUNIT"/><hc:prev value="{prev}" unit="HWPUNIT"/>'
                  f'<hc:next value="{nxt}" unit="HWPUNIT"/></hh:margin>'
                  f'<hh:lineSpacing type="PERCENT" value="{line}" unit="HWPUNIT"/>')
        PARA_XML.append(
            f'<hh:paraPr id="{pid}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="0" '
            f'suppressLineNumbers="0" checked="0"><hh:align horizontal="{align}" vertical="BASELINE"/>'
            f'<hh:heading type="NONE" idRef="0" level="0"/>'
            f'<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" '
            f'keepWithNext="{int(keep_next)}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>'
            f'<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>'
            f'<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">{margin}</hp:case>'
            f'<hp:default>{margin}</hp:default></hp:switch>'
            f'<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>'
            f'</hh:paraPr>')
    return PARA[key]


# ───────────── 테두리·배경 (id 3부터) ─────────────
def border_fill(bid, sides, fill=None):
    def side(name, spec):
        t, w, c = spec if spec else ('NONE', '0.1 mm', '#000000')
        return f'<hh:{name} type="{t}" width="{w}" color="{c}"/>'
    l, r, t, b = sides
    brush = (f'<hc:fillBrush><hc:winBrush faceColor="{fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>'
             if fill else '')
    return (f'<hh:borderFill id="{bid}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">'
            '<hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>'
            + side('leftBorder', l) + side('rightBorder', r) + side('topBorder', t) + side('bottomBorder', b) +
            '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>' + brush + '</hh:borderFill>')


LINE = ('SOLID', '0.12 mm', '#999999')
BF = {'cell': 3, 'head': 4, 'pre': 5, 'note': 6, 'fill': 7}
BF_XML = [
    border_fill(3, (LINE,) * 4),
    border_fill(4, (LINE,) * 4, '#E6EAF3'),
    border_fill(5, (('SOLID', '0.12 mm', '#DDDDDD'),) * 4, '#F5F6F8'),
    border_fill(6, (('SOLID', '0.4 mm', '#999999'), None, None, None)),
    border_fill(7, (LINE,) * 4, '#FFF3A8'),
]

# ───────────── HTML 읽기 ─────────────
class Doc(HTMLParser):
    """블록 목록: (kind, attrs, runs | rows | src)"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.stack, self.runs = [], [], None
        self.bold = 0; self.fill = 0; self.in_body = False
        self.table = None; self.row = None; self.cell = None
        self.list_kind = []; self.counter = []
        self.fig = None; self.pre = False

    def start_runs(self, kind, attrs):
        self.runs = []; self.cur = (kind, dict(attrs))

    def end_runs(self):
        if self.runs is not None:
            kind, attrs = self.cur
            if self.cell is not None:
                self.cell['paras'].append(self.runs)
            else:
                self.blocks.append((kind, attrs, self.runs))
        self.runs = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'body': self.in_body = True
        if not self.in_body: return
        if tag in ('h1', 'h2', 'h3', 'p', 'figcaption') and self.cell is None:
            self.start_runs(tag, attrs)
            if tag == 'p' and a.get('class') == 'subtitle': self.cur = ('subtitle', a)
        elif tag == 'div' and a.get('class') == 'subtitle':
            self.start_runs('subtitle', attrs)
        elif tag == 'pre':
            self.pre = True; self.start_runs('pre', attrs)
        elif tag in ('ul', 'ol'):
            self.list_kind.append(tag); self.counter.append(0)
        elif tag == 'li':
            self.counter[-1] += 1
            self.start_runs('li', attrs)
            mark = f'{self.counter[-1]}. ' if self.list_kind[-1] == 'ol' else '• '
            self.runs.append((mark, False, False))
        elif tag == 'table':
            self.table = {'cls': a.get('class', ''), 'rows': []}
        elif tag == 'tr':
            self.row = []
        elif tag in ('td', 'th'):
            cls = a.get('class', '')
            w = re.search(r'width:\s*([\d.]+)%', a.get('style', ''))
            self.cell = {'head': tag == 'th' or 'k' in cls.split(), 'center': 'center' in cls.split(),
                         'w': float(w.group(1)) if w else None, 'paras': []}
            self.runs = []; self.cur = ('cell', {})
        elif tag == 'br' and self.runs is not None:
            if self.cell is not None:
                self.cell['paras'].append(self.runs); self.runs = []
            else:
                kind, attrs_ = self.cur
                self.blocks.append((kind, attrs_, self.runs)); self.runs = []
        elif tag == 'b':
            self.bold += 1
        elif tag == 'span' and 'fill' in a.get('class', ''):
            self.fill += 1
        elif tag == 'img' and self.fig is not None:
            self.fig['src'] = a['src']

        if tag == 'figure':
            self.fig = {}

    def handle_endtag(self, tag):
        if not self.in_body: return
        if tag in ('h1', 'h2', 'h3', 'p', 'figcaption', 'li', 'div') and self.cell is None:
            if tag == 'figcaption' and self.fig is not None:
                self.blocks.append(('img', {}, self.fig['src']))
            self.end_runs()
        elif tag == 'pre':
            self.pre = False; self.end_runs()
        elif tag in ('ul', 'ol'):
            self.list_kind.pop(); self.counter.pop()
        elif tag in ('td', 'th'):
            self.cell['paras'].append(self.runs); self.runs = None
            self.row.append(self.cell); self.cell = None
        elif tag == 'tr':
            self.table['rows'].append(self.row); self.row = None
        elif tag == 'table':
            self.blocks.append(('table', {'cls': self.table['cls']}, self.table['rows'])); self.table = None
        elif tag == 'b':
            self.bold -= 1
        elif tag == 'span' and self.fill:
            self.fill -= 1
        elif tag == 'figure':
            if self.fig and 'src' in self.fig and not any(b[0] == 'img' and b[2] == self.fig['src'] for b in self.blocks):
                self.blocks.append(('img', {}, self.fig['src']))
            self.fig = None

    def handle_data(self, data):
        if self.runs is None: return
        if not self.pre:
            data = re.sub(r'\s+', ' ', data.replace('\xa0', ' ⁠')).replace('⁠', '')
        self.runs.append((data, self.bold > 0, self.fill > 0))


# ───────────── XML 만들기 ─────────────
PID = [1000]


def nid():
    PID[0] += 1
    return PID[0]


def esc(t):
    return html.escape(t, quote=False)


def runs_xml(runs, size, color='#000000', force_bold=False):
    out = []
    for text, bold, fill in runs:
        if not text: continue
        cid = char_id(size, bold or force_bold, color, '#FFF3A8' if fill else 'none')
        out.append(f'<hp:run charPrIDRef="{cid}"><hp:t>{esc(text)}</hp:t></hp:run>')
    return ''.join(out) or f'<hp:run charPrIDRef="{char_id(size)}"><hp:t/></hp:run>'


def strip_runs(runs):
    """앞뒤 공백 정리"""
    runs = [list(r) for r in runs if r[0]]
    if runs: runs[0][0] = runs[0][0].lstrip()
    if runs: runs[-1][0] = runs[-1][0].rstrip()
    return [tuple(r) for r in runs if r[0]]


def p_xml(pid, body, page_break=False):
    return (f'<hp:p id="{nid()}" paraPrIDRef="{pid}" styleIDRef="0" pageBreak="{int(page_break)}" '
            f'columnBreak="0" merged="0">{body}</hp:p>')


def table_xml(rows, widths=None, size=9.5, line=125, bf_override=None):
    ncol = max(len(r) for r in rows)
    if widths is None:
        pct = [None] * ncol
        for r in rows:
            for i, c in enumerate(r):
                if c.get('w') and pct[i] is None: pct[i] = c['w']
        known = sum(p for p in pct if p); rest = [i for i, p in enumerate(pct) if not p]
        for i in rest: pct[i] = (100 - known) / len(rest)
        widths = [int(TEXT_W * p / 100) for p in pct]
        widths[-1] = TEXT_W - sum(widths[:-1])
    trs = []
    cell_pid = para_id('LEFT', line, 0, 0)
    for ri, r in enumerate(rows):
        tcs = []
        for ci, c in enumerate(r):
            bf = bf_override or (BF['head'] if c['head'] else BF['cell'])
            pid = para_id('CENTER', line, 0, 0) if c.get('center') else cell_pid
            paras = ''.join(p_xml(pid, runs_xml(strip_runs(p), size, force_bold=c['head'] and not bf_override))
                            for p in (c['paras'] or [[]]))
            tcs.append(
                f'<hp:tc name="" header="{int(ri == 0 and all(x["head"] for x in r))}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="{bf}">'
                f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" '
                f'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{paras}</hp:subList>'
                f'<hp:cellAddr colAddr="{ci}" rowAddr="{ri}"/><hp:cellSpan colSpan="1" rowSpan="1"/>'
                f'<hp:cellSz width="{widths[ci]}" height="1000"/><hp:cellMargin left="500" right="500" top="150" bottom="150"/></hp:tc>')
        trs.append('<hp:tr>' + ''.join(tcs) + '</hp:tr>')
    tid = nid()
    tbl = (f'<hp:tbl id="{tid}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" '
           f'dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="{len(rows)}" colCnt="{ncol}" cellSpacing="0" '
           f'borderFillIDRef="{BF["cell"]}" noAdjust="0">'
           f'<hp:sz width="{TEXT_W}" widthRelTo="ABSOLUTE" height="{1000 * len(rows)}" heightRelTo="ABSOLUTE" protect="0"/>'
           f'<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" '
           f'horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
           f'<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="500" right="500" top="150" bottom="150"/>'
           + ''.join(trs) + '</hp:tbl>')
    return p_xml(para_id('LEFT', 100, 100, 300), f'<hp:run charPrIDRef="{char_id(10)}">{tbl}<hp:t/></hp:run>')


def png_size(path):
    with open(path, 'rb') as f:
        head = f.read(24)
    return struct.unpack('>II', head[16:24])


IMAGES = []


def pic_xml(src):
    path = (SRC.parent / src).resolve()
    w_px, h_px = png_size(path)
    IMAGES.append(path)
    item = f'image{len(IMAGES)}'
    w = TEXT_W; h = int(TEXT_W * h_px / w_px)
    ow, oh = w_px * 75, h_px * 75      # 96dpi 기준 원본 크기
    pic = (f'<hp:pic id="{nid()}" zOrder="{len(IMAGES)}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" '
           f'lock="0" dropcapstyle="None" href="" groupLevel="0" instid="{nid()}" reverse="0">'
           f'<hp:offset x="0" y="0"/><hp:orgSz width="{w}" height="{h}"/><hp:curSz width="{w}" height="{h}"/>'
           f'<hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="{w // 2}" centerY="{h // 2}" rotateimage="1"/>'
           f'<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
           f'<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>'
           f'<hc:img binaryItemIDRef="{item}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>'
           f'<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="{w}" y="0"/><hc:pt2 x="{w}" y="{h}"/><hc:pt3 x="0" y="{h}"/></hp:imgRect>'
           f'<hp:imgClip left="0" right="{ow}" top="0" bottom="{oh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>'
           f'<hp:imgDim dimwidth="{ow}" dimheight="{oh}"/><hp:effects/>'
           f'<hp:sz width="{w}" widthRelTo="ABSOLUTE" height="{h}" heightRelTo="ABSOLUTE" protect="0"/>'
           f'<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" '
           f'horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
           f'<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>')
    return p_xml(para_id('CENTER', 100, 200, 100), f'<hp:run charPrIDRef="{char_id(10)}">{pic}<hp:t/></hp:run>')


def build_body(blocks, sec_pr):
    out = []
    first = True
    for kind, attrs, data in blocks:
        cls = attrs.get('class', '') if isinstance(attrs, dict) else ''
        if kind == 'table':
            out.append(table_xml(data)); continue
        if kind == 'img':
            out.append(pic_xml(data)); continue
        if kind == 'pre':
            text = ''.join(t for t, _, _ in data).strip('\n')
            lines = text.split('\n')
            cell = {'head': False, 'w': 100, 'paras': [[(ln, False, False)] for ln in lines]}
            out.append(table_xml([[cell]], [TEXT_W], size=8.5, line=135, bf_override=BF['pre'])); continue
        runs = strip_runs(data)
        if kind == 'p' and 'note' in cls:
            cell = {'head': False, 'w': 100, 'paras': [runs]}
            out.append(table_xml([[cell]], [TEXT_W], size=9.5, line=135, bf_override=BF['note'])); continue
        if kind == 'h1':
            body = runs_xml(runs, 20, force_bold=True); pid = para_id('LEFT', 130, 0, 100)
        elif kind == 'subtitle':
            body = runs_xml(runs, 16, force_bold=True); pid = para_id('LEFT', 130, 0, 1000)
        elif kind == 'h2':
            body = runs_xml(runs, 15, force_bold=True); pid = para_id('LEFT', 130, 1200, 400, keep_next=True)
        elif kind == 'h3':
            body = runs_xml(runs, 12, '#434343', force_bold=True); pid = para_id('LEFT', 130, 800, 300, keep_next=True)
        elif kind == 'li':
            body = runs_xml(runs, 10); pid = para_id('JUSTIFY', 140, 0, 100, left=1600, indent=-900)
        elif kind == 'figcaption':
            body = runs_xml(runs, 8.5, '#555555'); pid = para_id('LEFT', 130, 0, 400)
        elif 'src' in cls:
            body = runs_xml(runs, 8, '#444444'); pid = para_id('JUSTIFY', 130, 0, 300)
        elif 'one' in cls:
            body = runs_xml(runs, 11, force_bold=True); pid = para_id('JUSTIFY', 140, 0, 400)
        else:
            body = runs_xml(runs, 10); pid = para_id('JUSTIFY', 140, 0, 300)
        if first:
            body = sec_pr + body; first = False
        out.append(p_xml(pid, body))
    return ''.join(out)


def main():
    doc = Doc(); doc.feed(SRC.read_text(encoding='utf-8'))
    work = OUT.with_suffix('.build')
    shutil.rmtree(work, ignore_errors=True)
    with zipfile.ZipFile(TEMPLATE) as z:
        z.extractall(work)
    sec = (work / 'Contents' / 'section0.xml').read_text(encoding='utf-8')
    root_open = sec[:sec.index('<hp:p ')]
    sec_run = re.search(r'<hp:run charPrIDRef="0"><hp:secPr.*?</hp:run>', sec, re.S).group(0)
    sec_run = re.sub(r'<hp:pagePr [^>]*>', f'<hp:pagePr landscape="WIDELY" width="{PAGE_W}" height="{PAGE_H}" gutterType="LEFT_ONLY">', sec_run)
    sec_run = re.sub(r'<hp:margin [^>]*/>', f'<hp:margin header="0" footer="0" gutter="0" left="{M_LR}" right="{M_LR}" top="{M_TB}" bottom="{M_TB}"/>', sec_run)
    body = build_body(doc.blocks, sec_run)
    (work / 'Contents' / 'section0.xml').write_text(root_open + body + '</hs:sec>', encoding='utf-8')

    head = (work / 'Contents' / 'header.xml').read_text(encoding='utf-8')
    def append(tag, items, start_cnt):
        nonlocal head
        head = re.sub(rf'<hh:{tag} itemCnt="\d+">', f'<hh:{tag} itemCnt="{start_cnt + len(items)}">', head)
        head = head.replace(f'</hh:{tag}>', ''.join(items) + f'</hh:{tag}>')
    append('borderFills', BF_XML, 2)
    append('charProperties', CHAR_XML, 7)
    append('paraProperties', PARA_XML, 20)
    (work / 'Contents' / 'header.xml').write_text(head, encoding='utf-8')

    hpf = (work / 'Contents' / 'content.hpf').read_text(encoding='utf-8')
    items = ''
    (work / 'BinData').mkdir(exist_ok=True)
    for i, p in enumerate(IMAGES, 1):
        shutil.copy(p, work / 'BinData' / f'image{i}.png')
        items += f'<opf:item id="image{i}" href="BinData/image{i}.png" media-type="image/png" isEmbeded="1"/>'
    hpf = hpf.replace('<opf:item id="settings"', items + '<opf:item id="settings"')
    hpf = hpf.replace('<opf:title/>', '<opf:title>밤소리 예산 — 예선 기획안</opf:title>')
    (work / 'Contents' / 'content.hpf').write_text(hpf, encoding='utf-8')

    text = ' '.join(''.join(t for t, _, _ in d) for k, a, d in doc.blocks if k not in ('table', 'img'))
    (work / 'Preview' / 'PrvText.txt').write_text(re.sub(r'\s+', ' ', text)[:1000], encoding='utf-8')
    if PREVIEW.exists():
        shutil.copy(PREVIEW, work / 'Preview' / 'PrvImage.png')

    # mimetype은 맨 앞, 압축 없이
    if OUT.exists(): OUT.unlink()
    order = ['mimetype', 'version.xml', 'Contents/header.xml', 'Contents/section0.xml', 'Preview/PrvText.txt', 'settings.xml',
             'Preview/PrvImage.png', 'META-INF/container.rdf', 'Contents/content.hpf', 'META-INF/container.xml', 'META-INF/manifest.xml']
    order += [f'BinData/image{i}.png' for i in range(1, len(IMAGES) + 1)]
    with zipfile.ZipFile(OUT, 'w') as z:
        for name in order:
            z.write(work / name, name, compress_type=zipfile.ZIP_STORED if name == 'mimetype' or name.endswith('.png') else zipfile.ZIP_DEFLATED)
    shutil.rmtree(work)
    print(f'{OUT.name}: 블록 {len(doc.blocks)}개, 표 {sum(1 for b in doc.blocks if b[0] == "table")}개, 그림 {len(IMAGES)}개, '
          f'글자 모양 {len(CHAR)}개, 문단 모양 {len(PARA)}개')


if __name__ == '__main__':
    main()
