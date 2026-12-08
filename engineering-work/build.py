"""Build the one-page, navy-and-gold engineering work sample."""
import argparse
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader
from pypdf.generic import ContentStream

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", nargs="?", type=Path, default=ROOT / "Ryan-Gurganious-Engineering-Work.pdf")
parser.add_argument("--check", action="store_true", help="rebuild to a temporary file and compare the committed PDF")
args = parser.parse_args()
OUT = args.output.resolve()
if args.check:
    _tmp = tempfile.NamedTemporaryFile(prefix="mathcase-engineering-", suffix=".pdf", delete=False)
    _tmp.close()
    OUT = Path(_tmp.name)
BRAND = ROOT / "assets"
FACTS = json.loads((Path(__file__).with_name("facts.json")).read_text(encoding="utf-8"))
FONTS = Path(__file__).with_name("fonts")
for name, file in [("Serif", "Gelasio-Regular.ttf"), ("Serif-Bold", "Gelasio-Bold.ttf"), ("Serif-Italic", "Gelasio-Italic.ttf"),
                   ("Sans", "NotoSans-Regular.ttf"), ("Sans-Bold", "NotoSans-Bold.ttf"), ("Sans-Semi", "NotoSans-SemiBold.ttf"),
                   ("Sans-Light", "NotoSans-Light.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(FONTS / file)))
pdfmetrics.registerFontFamily("Sans", normal="Sans", bold="Sans-Bold", italic="Sans", boldItalic="Sans-Bold")

NAVY = HexColor("#0D1A30")
NAVY2 = HexColor("#16284A")
GOLD = HexColor("#D9A441")
GOLD_SOFT = HexColor("#F0D9A6")
IVORY = HexColor("#F6F1E6")
PAPER = HexColor("#FBF8F1")
INK = HexColor("#1B2333")
BODY = HexColor("#3A4356")
MUTED = HexColor("#6B7284")
CARD_RULE = HexColor("#E4D9C2")

W, H = letter
M = 36  # page margin

# Image prep: circular portrait with gold ring, and the MathCase art cropped to the case.
work = Path(__file__).with_name("work")
work.mkdir(exist_ok=True)
photo = Image.open(BRAND / "ryan-gurganious-profile.jpg").convert("RGB").crop((15, 30, 305, 320)).resize((480, 480), Image.LANCZOS)
mask = Image.new("L", photo.size, 0)
ImageDraw.Draw(mask).ellipse((0, 0, 479, 479), fill=255)
photo.putalpha(mask)
photo.save(work / "photo.png")
art = Image.open(BRAND / "mathcase-branding-kit" / "mathcase-lockup-960.png").convert("RGB")
art.crop((150, 20, 810, 640)).save(work / "art.jpg", quality=92)

c = canvas.Canvas(str(OUT), pagesize=letter, invariant=1)
c.setTitle("Ryan J. Gurganious - Engineering work")
c.setAuthor("Ryan J. Gurganious")
c.setSubject("AI builder work sample: MathCase, Determinex, Villa, CORE-ET")

# Page background.
c.setFillColor(PAPER)
c.rect(0, 0, W, H, stroke=0, fill=1)


def para(text, style, x, y_top, width):
    p = Paragraph(text, style)
    _, h = p.wrap(width, 1000)
    p.drawOn(c, x, y_top - h)
    return h


def link(label, url, shown, dark=False):
    lab = "#F0D9A6" if dark else "#9A6B12"
    shw = "#AEB8CC" if dark else "#6B7284"
    return (f'<a href="{url}"><font name="Sans-Bold" color="{lab}">{label}</font></a>'
            f'<font color="{shw}"> {shown}</font>')


SEP = '<font color="#D9A441">&nbsp;&nbsp;•&nbsp;&nbsp;</font>'

# ---------------- Hero band ----------------
HERO_H = 176
c.setFillColor(NAVY)
c.rect(0, H - HERO_H, W, HERO_H, stroke=0, fill=1)
# Soft glow behind the portrait.
c.saveState()
for i, alpha in enumerate([0.04, 0.05, 0.07, 0.09]):
    c.setFillColor(Color(0.85, 0.64, 0.25, alpha=alpha))
    r = 92 - i * 12
    c.circle(W - M - 58, H - HERO_H / 2 - 4, r, stroke=0, fill=1)
c.restoreState()
c.setStrokeColor(GOLD)
c.setLineWidth(2.2)
c.line(0, H - HERO_H, W, H - HERO_H)
# Portrait.
px, py, pd = W - M - 104, H - HERO_H / 2 - 50, 92
c.drawImage(ImageReader(str(work / "photo.png")), px, py, pd, pd, mask="auto")
c.setStrokeColor(GOLD)
c.setLineWidth(2)
c.circle(px + pd / 2, py + pd / 2, pd / 2 + 1.5, stroke=1, fill=0)

c.setFillColor(GOLD)
c.setFont("Sans-Semi", 9.5)
c.drawString(M, H - 46, "R Y A N   J .   G U R G A N I O U S")
c.setFillColor(IVORY)
c.setFont("Serif-Bold", 34)
c.drawString(M, H - 86, "AI builder")
c.setFillColor(GOLD)
c.drawString(M + c.stringWidth("AI builder ", "Serif-Bold", 34), H - 86, "· remote")
intro = ParagraphStyle("intro", fontName="Sans-Light", fontSize=10.6, leading=15, textColor=HexColor("#D8DEEA"))
para("I build AI systems that show their work, and the checks that catch them when they are wrong. "
     "Seventeen years of federal service taught me to explain consequential decisions to the people they "
     "affect. I hold AI output to the same standard.", intro, M, H - 100, W - 2 * M - 140)

# ---------------- Featured MathCase card ----------------
y = H - HERO_H - 18
CARD_H = 262
cx, cw = M, W - 2 * M
c.setFillColor(NAVY)
c.roundRect(cx, y - CARD_H, cw, CARD_H, 10, stroke=0, fill=1)
c.setFillColor(NAVY2)
c.roundRect(cx, y - CARD_H, 182, CARD_H, 10, stroke=0, fill=1)
c.rect(cx + 170, y - CARD_H, 12, CARD_H, stroke=0, fill=1)
art_w = 162
c.drawImage(ImageReader(str(work / "art.jpg")), cx + 10, y - 12 - art_w * 620 / 660, art_w, art_w * 620 / 660)
c.setStrokeColor(GOLD)
c.setLineWidth(0.8)
c.rect(cx + 10, y - 12 - art_w * 620 / 660, art_w, art_w * 620 / 660, stroke=1, fill=0)
# Stat chips under the art.
chips = [(str(FACTS["kinds"]), "kinds of math"), (str(FACTS["tests"]), "automated tests")]
chip_y = y - CARD_H + 14
for i, (num, label) in enumerate(chips):
    by = chip_y + (2 - i) * 21
    c.setFillColor(GOLD)
    c.setFont("Serif-Bold", 13)
    c.drawRightString(cx + 52, by, num)
    c.setFillColor(HexColor("#C9D2E3"))
    c.setFont("Sans", 8.6)
    c.drawString(cx + 58, by + 1, label)

tx, tw = cx + 196, cw - 196 - 16
c.setFillColor(GOLD)
c.setFont("Sans-Semi", 8)
c.drawString(tx, y - 22, "F E A T U R E D   P R O J E C T")
head_dark = ParagraphStyle("hd", fontName="Serif-Bold", fontSize=17, leading=20, textColor=IVORY)
body_dark = ParagraphStyle("bd", fontName="Sans", fontSize=9.3, leading=13.2, textColor=HexColor("#D8DEEA"))
links_dark = ParagraphStyle("ld", fontName="Sans", fontSize=8, leading=11, textColor=HexColor("#AEB8CC"))
ty = y - 30
ty -= para('MathCase <font name="Serif-Italic" size="12.5" color="#F0D9A6">verified math answers, worked the way a mathematician would</font>',
           head_dark, tx, ty, tw) + 6
ty -= para("An MCP server that Claude, ChatGPT and other AI clients call with no login. It states the claim exactly, "
           "works it, checks it with an exact method (rational arithmetic, symbolic algebra, Z3, Lean 4), and returns "
           "a receipt anyone can replay. A changed receipt is refused. It covers " + str(FACTS["kinds"]) + " kinds of math "
           "today, and it says so when a question is outside them.", body_dark, tx, ty, tw) + 6
ty -= para('<font name="Sans-Bold" color="#F0D9A6">How I built it.</font> One AI agent builds and a second checks it '
           "independently. Nothing merges until the checker reruns the suites on the exact commit, scores held-out "
           "questions, and alters each receipt to prove it is refused. " + str(FACTS["tests"]) + " automated tests run on "
           "every change, on Linux and Windows.", body_dark, tx, ty, tw) + 6
ty -= para('<font name="Sans-Bold" color="#F0D9A6">One catch.</font> One test passed locally but read git history, so it '
           "failed in CI. The fix pins hashes, and every PR is now tested in a shallow clone.", body_dark, tx, ty, tw) + 8
para(SEP.join([link("Try it", "https://darthceltic.github.io/mathcase/", "darthceltic.github.io/mathcase", True),
               link("Release " + FACTS["version"], "https://github.com/DarthCeltic/MathCase/releases", "github.com/DarthCeltic/MathCase/releases", True),
               link("How it is checked", "https://darthceltic.github.io/mathcase/results-index.html", "darthceltic.github.io/mathcase/results-index.html", True),
               link("Source", "https://github.com/DarthCeltic/MathCase", "github.com/DarthCeltic/MathCase", True)]),
     links_dark, tx, ty, tw)

# ---------------- Three project cards ----------------
y = y - CARD_H - 16
gap = 12
col_w = (cw - 2 * gap) / 3
CARD2_H = 200
head = ParagraphStyle("h", fontName="Serif-Bold", fontSize=13.5, leading=16, textColor=INK)
q = ParagraphStyle("q", fontName="Serif-Italic", fontSize=9.6, leading=12.2, textColor=HexColor("#9A6B12"))
body = ParagraphStyle("b", fontName="Sans", fontSize=8.6, leading=12, textColor=BODY)
lk = ParagraphStyle("l", fontName="Sans", fontSize=7.6, leading=10.4, textColor=MUTED)
cards = [
    ("Determinex", "Can the verifier catch a wrong answer?",
     "A local test accepts the known-good solution, rejects the wrong output and detects a damaged reference. "
     "Run python -B verify.py from the repository. The examples show exactly which failures the verifier catches.",
     [link("Watch the demo", "https://youtu.be/eI_AE5k_yv8", "youtu.be/eI_AE5k_yv8"),
      link("Inspect the verifier", "https://github.com/DarthCeltic/Determinex/blob/18e9e5196feeb97a11866dc61ba118bb9fab3c49/verify.py",
           "github.com/DarthCeltic/Determinex")]),
    ("Villa", "Why did an existing 118 MB file look missing?",
     "A download finished in about 86 seconds, but the client cut it off at 30. My merged change kept active "
     "transfers alive and preserved the error when a transfer really did fail. The pull request records the "
     "reproduction and the fix.",
     [link("Read merged PR #1440", "https://github.com/ScrollPrize/villa/pull/1440", "github.com/ScrollPrize/villa/pull/1440")]),
    ("CORE-ET", "Measure on RISC-V hardware",
     "I earned Most Validated Model Ports for 16 variants across 15 model families. For a YOLO kernel change, "
     "I used AI to break down the code and directed small benchmarks. One test gave the compiler freedom to "
     "choose accumulator registers.",
     [link("Read the organizer recap", "https://blog.aifoundry.org/p/the-people-the-drama-the-kernels", "blog.aifoundry.org"),
      link("Inspect the kernel change", "https://github.com/aifoundry-org/hf-hackathon/pull/61", "github.com/aifoundry-org/hf-hackathon")]),
]
for i, (name, question, text, links) in enumerate(cards):
    x = cx + i * (col_w + gap)
    c.setFillColor(HexColor("#FFFFFF"))
    c.setStrokeColor(CARD_RULE)
    c.setLineWidth(0.8)
    c.roundRect(x, y - CARD2_H, col_w, CARD2_H, 8, stroke=1, fill=1)
    c.setFillColor(GOLD)
    c.rect(x + 14, y - 4, 30, 3, stroke=0, fill=1)
    ix, iw = x + 14, col_w - 28
    iy = y - 16
    iy -= para(name, head, ix, iy, iw) + 2
    iy -= para(question, q, ix, iy, iw) + 6
    iy -= para(text, body, ix, iy, iw) + 6
    for item in links:
        iy -= para(item, lk, ix, iy, iw) + 2

# ---------------- How I work ----------------
y = y - CARD2_H - 22
c.setFillColor(INK)
c.setFont("Serif-Bold", 14)
c.drawString(M, y - 4, "How I work")
c.setStrokeColor(GOLD)
c.setLineWidth(1)
c.line(M + c.stringWidth("How I work", "Serif-Bold", 14) + 10, y + 1, W - M, y + 1)
pillars = [("01", "The AI that writes the work never grades it.", "An independent check decides."),
           ("02", "Receipts over claims.", "Every result carries the evidence to recheck it."),
           ("03", "Verdict first.", "Limits stated, in plain language.")]
py_top = y - 18
pw = (cw - 2 * gap) / 3
pill = ParagraphStyle("p", fontName="Sans", fontSize=8.8, leading=12, textColor=BODY)
for i, (num, strong, rest) in enumerate(pillars):
    x = M + i * (pw + gap)
    c.setFillColor(GOLD)
    c.setFont("Serif-Bold", 22)
    c.drawString(x, py_top - 20, num)
    para(f'<font name="Sans-Bold" color="#1B2333">{strong}</font> {rest}', pill, x + 32, py_top - 2, pw - 34)

# ---------------- Footer band ----------------
FOOT_H = 34
c.setFillColor(NAVY)
c.rect(0, 0, W, FOOT_H, stroke=0, fill=1)
c.setStrokeColor(GOLD)
c.setLineWidth(1.4)
c.line(0, FOOT_H, W, FOOT_H)
foot = ParagraphStyle("f", fontName="Sans", fontSize=7.9, leading=11, textColor=HexColor("#AEB8CC"))
para(SEP.join([link("Portfolio", "https://darthceltic.github.io/", "darthceltic.github.io", True),
               link("GitHub", "https://github.com/DarthCeltic", "github.com/DarthCeltic", True),
               link("LinkedIn", "https://www.linkedin.com/in/ryan-gurganious/", "linkedin.com/in/ryan-gurganious", True),
               link("Email", "mailto:darthceltic1985@gmail.com", "darthceltic1985@gmail.com", True)]),
     foot, M, 23, W - 2 * M)

c.showPage()
c.save()


def _image_signature(image) -> tuple:
    """Return dimensions and a pixel-level identity for one embedded image.

    PNG assets are compared exactly. JPEG assets are reduced to a small,
    quantized RGB fingerprint so small decoder differences between platforms
    are absorbed. Re-encoding at another quality is a change and is refused.
    """
    pil = image.image.convert("RGBA")
    width, height = pil.size
    image_format = (image.image.format or "").upper()
    if image_format == "PNG" or image.name.lower().endswith(".png"):
        pixels = pil.tobytes()
        return (image.name, width, height, image_format, "exact", hashlib.sha256(pixels).hexdigest())
    sample = pil.convert("RGB").resize((32, 32), Image.Resampling.BILINEAR)
    quantized = bytes((channel // 8) * 8 for channel in sample.tobytes())
    return (image.name, width, height, image_format, "jpeg-tolerant", hashlib.sha256(quantized).hexdigest())


def _pdf_signature(path: Path) -> tuple:
    """Return the portable page, text, operator, image and link contract.

    The PDF byte stream is intentionally excluded. Text coordinates and
    effective font sizes are rounded to 0.1 point so platform-specific font
    placement noise does not make a stable build fail. Every page-content
    operator and operand is also recorded in order; numeric operands are
    rounded to 0.1 so platform-specific float noise does not make a stable
    build fail, while font, shape, colour, text and placement changes remain
    visible to the contract.
    """

    def operand_signature(value):
        if isinstance(value, (int, float)):
            return round(float(value), 1)
        if isinstance(value, (list, tuple)):
            return tuple(operand_signature(item) for item in value)
        return str(value)

    reader = PdfReader(str(path))
    pages = []
    fonts = set()
    links = set()
    for page in reader.pages:
        text = " ".join((page.extract_text() or "").split())
        media = tuple(round(float(value), 3) for value in page.mediabox)
        page_links = set()
        for annotation in page.get("/Annots", []):
            action = annotation.get_object().get("/A")
            if action and action.get("/URI"):
                page_links.add(str(action["/URI"]))
        resources = page.get("/Resources") or {}
        for font in (resources.get("/Font") or {}).values():
            basefont = font.get_object().get("/BaseFont")
            if basefont:
                fonts.add(str(basefont))
        links.update(page_links)
        content = ContentStream(page.get_contents(), reader)
        operators = tuple(
            (
                operator.decode("ascii", errors="replace") if isinstance(operator, bytes) else str(operator),
                tuple(operand_signature(value) for value in operands),
            )
            for operands, operator in content.operations
        )
        text_lines = []

        def visitor_text(fragment, _cm, tm, _font_dict, _font_size):
            fragment = " ".join((fragment or "").split())
            if fragment:
                scale = math.hypot(float(tm[0]), float(tm[1]))
                text_lines.append(
                    (
                        fragment,
                        round(float(tm[4]), 1),
                        round(float(tm[5]), 1),
                        round(float(_font_size) * scale, 1),
                    )
                )

        page.extract_text(visitor_text=visitor_text)
        placements = []
        colors = []

        def visitor_operand_before(operator, operands, cm, _tm):
            if operator == b"Do" and operands:
                placements.append(
                    (
                        str(operands[0]).lstrip("/"),
                        tuple(round(float(value), 1) for value in cm),
                    )
                )
            if operator in {b"rg", b"RG", b"g", b"G", b"k", b"K", b"sc", b"scn", b"SC", b"SCN"}:
                rounded = []
                for value in operands:
                    try:
                        rounded.append(round(float(value), 3))
                    except (TypeError, ValueError):
                        rounded.append(str(value))
                colors.append((operator.decode("ascii"), tuple(rounded)))

        page.extract_text(visitor_operand_before=visitor_operand_before)
        images = tuple(sorted(_image_signature(image) for image in page.images))
        pages.append((media, text, operators, tuple(text_lines), images, tuple(placements), tuple(colors), tuple(sorted(page_links))))
    return (len(reader.pages), tuple(pages), tuple(sorted(fonts)), tuple(sorted(links)))


if args.check:
    committed = args.output.resolve()
    if not committed.is_file():
        raise SystemExit("ENGINEERING_WORK_CHECK_FAILED: committed PDF is missing")
    if _pdf_signature(committed) != _pdf_signature(OUT):
        raise SystemExit("ENGINEERING_WORK_CHECK_FAILED: stable page, text, link or font contract differs")
    OUT.unlink(missing_ok=True)
    print(f"ENGINEERING_WORK_CHECK_OK stable-contract {committed}")
else:
    print("built", OUT)
