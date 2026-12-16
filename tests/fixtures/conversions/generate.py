"""Regenerate the synthetic conversion inputs. See README.md for the upstream PDF/A fixtures."""

import argparse
import base64
import csv
import io
from datetime import date
from pathlib import Path

from docx import Document
from openpyxl import Workbook
from openpyxl.styles import Font
from PIL import Image, ImageDraw, ImageFont
from pillow_heif import register_heif_opener
from pptx import Presentation
from pptx.util import Inches
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent
BODY = "Tiếng Việt có dấu: Nguyễn Ánh, Đà Nẵng, cà phê."
TABLE_ROWS = [
    ("Mặt hàng", "Số lượng", "Đơn giá", "Ghi chú"),
    ("Cà phê", 2, 45000, "Loại A, hộp nhỏ"),
    ("Trà sen", 3, 38000, 'Ghi "mẫu"'),
    ("Bánh quế", 0, 12500, "=1+1"),
]


def new_pdf(filename, title, size=(480, 600)):
    pdf = canvas.Canvas(str(OUT / filename), pagesize=size, invariant=1)
    pdf.setTitle(title)
    pdf.setAuthor("FrondPDF QA")
    return pdf


def banner(pdf, title, width=480, height=600):
    pdf.setFillColor(HexColor("#163852"))
    pdf.rect(0, height - 76, width, 76, fill=1, stroke=0)
    pdf.setFillColor(HexColor("#ffffff"))
    pdf.setFont("FixtureSans", 20)
    pdf.drawString(30, height - 46, title)
    pdf.setFillColor(HexColor("#163852"))
    pdf.setFont("FixtureSans", 12)


def make_text_and_tables():
    pdf = new_pdf("text-layout.pdf", "Synthetic text and layout")
    banner(pdf, "Hồ sơ kiểm thử")
    pdf.drawString(30, 485, BODY)
    pdf.drawString(30, 447, "P1-END · Chữ có thể chọn và sao chép.")
    pdf.showPage()

    banner(pdf, "Hai cột")
    # Interleave content operations by row to exercise reading-order reconstruction.
    for row, (left, right) in enumerate([
        ("LEFT-1: Ngày đầu", "RIGHT-1: Mẫu riêng"),
        ("LEFT-2: Dòng thứ hai", "RIGHT-2: Điểm kiểm tra"),
        ("LEFT-3: Hết cột trái", "RIGHT-3: Hết cột phải"),
    ]):
        pdf.drawString(30, 481 - row * 28, left)
        pdf.drawString(255, 481 - row * 28, right)
    pdf.showPage()

    pdf.setPageSize((600, 400))
    banner(pdf, "Trang ngang", 600, 400)
    pdf.drawString(30, 275, "LANDSCAPE-3 · Page order and aspect ratio")
    pdf.showPage()
    pdf.save()

    pdf = new_pdf("table-input.pdf", "Synthetic table")
    banner(pdf, "Bảng mặt hàng")
    for row, values in enumerate(TABLE_ROWS):
        y = 476 - row * 32
        if row % 2 == 0:
            pdf.setFillColor(HexColor("#ecf3fa"))
            pdf.rect(30, y - 8, 420, 27, fill=1, stroke=0)
        pdf.setFillColor(HexColor("#163852"))
        for x, value in zip((40, 145, 231, 315), values):
            pdf.drawString(x, y, str(value))
    pdf.save()
    with (OUT / "table-expected.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        for row in TABLE_ROWS:
            writer.writerow([*row[:3], "'" + row[3] if row[3].startswith("=") else row[3]])


def make_images(font_path):
    register_heif_opener()
    font = ImageFont.truetype(str(font_path), 30)
    frames = [Image.new("RGB", (16, 16), color) for color in ("#163852", "#d27c40")]
    for extension in ("webp", "avif"):
        frames[0].save(
            OUT / f"animated.{extension}", save_all=True, append_images=frames[1:], duration=120, loop=0
        )

    def card(size, text, color):
        img = Image.new("RGB", size, color)
        draw = ImageDraw.Draw(img)
        draw.rectangle((15, 15, size[0] - 16, size[1] - 16), outline="#163852", width=3)
        draw.text((30, 40), text, font=font, fill="#163852")
        return img

    logo = Image.new("RGBA", (180, 120))
    draw = ImageDraw.Draw(logo)
    draw.ellipse((18, 18, 150, 100), fill=(47, 126, 126, 160))
    draw.rectangle((65, 32, 110, 88), fill=(245, 154, 74, 255))
    logo.save(OUT / "transparent.webp", lossless=True)

    landscape = card((480, 300), "Ảnh ngang · AVIF", "#e8f4f8")
    landscape.save(OUT / "landscape.avif", quality=80)
    portrait = card((300, 480), "Ảnh dọc · HEIC", "#f9ebd0")
    portrait.save(OUT / "portrait.heic", format="HEIF", quality=85)
    jpeg = OUT / "embedded-photo.jpg"
    landscape.save(jpeg, quality=88)

    page_one = card((430, 540), "TIFF 1 · Trang dọc", "#f7f4e8")
    page_two = card((540, 360), "TIFF 2 · Trang ngang", "#eef2f8")
    page_one.save(OUT / "two-pages.tiff", save_all=True, append_images=[page_two], compression="tiff_deflate")
    scan = new_pdf("scan-only.pdf", "Synthetic scan without OCR", (430, 540))
    scan.drawImage(ImageReader(page_one), 0, 0)
    scan.save()

    pdf = new_pdf("image-assets.pdf", "Synthetic embedded assets")
    banner(pdf, "Ảnh nhúng và vector")
    pdf.drawString(30, 483, "JPEG 480 × 300")
    pdf.drawImage(str(jpeg), 30, 306, width=240, height=150)
    pdf.drawString(30, 270, "RGBA 180 × 120")
    pdf.drawImage(ImageReader(logo), 30, 133, width=180, height=120, mask="auto")
    pdf.drawString(30, 91, "Vector control")
    pdf.setStrokeColor(HexColor("#d27c40"))
    pdf.circle(160, 96, 18)
    pdf.save()
    return logo


def make_text_inputs(logo):
    (OUT / "vietnamese.txt").write_text(
        f"Hồ sơ mẫu\n\n{BODY}\nDòng hai\tCó tab\nDòng ba giữ nguyên dấu tiếng Việt.\n", encoding="utf-8"
    )
    (OUT / "structured.md").write_text(
        f"# Hồ sơ mẫu\n\n{BODY}\n\n## Hạng mục\n\n- Cà phê\n- Trà sen\n\n"
        "```text\nDEMO-01\n```\n\n| Mục | SL |\n| --- | --- |\n| Bánh quế | 2 |\n", encoding="utf-8"
    )
    with io.BytesIO() as buffer:
        logo.save(buffer, format="PNG")
        embedded = base64.b64encode(buffer.getvalue()).decode("ascii")
    (OUT / "print-input.html").write_text(
        '<!doctype html>\n<html lang="vi"><meta charset="utf-8"><title>Hồ sơ mẫu</title>\n'
        '<style>body { font: 16px sans-serif; margin: 32px; } h1 { color: #163852; } '
        'img { width: 120px; } .page-two { break-before: page; }</style>\n'
        f'<h1>Hồ sơ bảng in</h1><p>{BODY}</p>\n'
        f'<img src="data:image/png;base64,{embedded}" alt="Logo giả lập">\n'
        '<section class="page-two"><h2>Trang thứ hai</h2>'
        '<img src="https://example.invalid/frondpdf-fixture.png" alt="Remote request canary"></section></html>\n',
        encoding="utf-8",
    )


def make_office():
    word = Document()
    word.add_heading("Hồ sơ chuyển đổi", level=0)
    word.add_paragraph(BODY)
    word.add_heading("Danh mục", level=1)
    table = word.add_table(rows=0, cols=3)
    table.style = "Light Shading Accent 1"
    for line in TABLE_ROWS:
        for cell, value in zip(table.add_row().cells, line):
            cell.text = str(value)
    word.add_picture(str(OUT / "embedded-photo.jpg"), width=Inches(2.5))
    word.add_page_break()
    word.add_paragraph("DOCX-PAGE-2")
    word.save(OUT / "office-input.docx")

    excel = Workbook()
    items = excel.active
    items.title = "Mặt hàng"
    items.append((*TABLE_ROWS[0][:3], "Thành tiền"))
    for row, values in enumerate(TABLE_ROWS[1:], start=2):
        items.append((*values[:3], f"=B{row}*C{row}"))
    items.append(("Tổng", None, None, "=SUM(D2:D4)"))
    for cell in items[1]:
        cell.font = Font(bold=True)
    for column, width in {"A": 18, "B": 12, "C": 14, "D": 16}.items():
        items.column_dimensions[column].width = width
    for row in range(2, 6):
        items[f"D{row}"].number_format = "#,##0"
    controls = excel.create_sheet("Kiểm tra")
    controls.append(["Bản ghi", "Ngày", "Mã dạng chữ"])
    controls.append(["DEMO-01", date(2026, 2, 3), "00123"])
    excel.save(OUT / "office-input.xlsx")

    deck = Presentation()
    first = deck.slides.add_slide(deck.slide_layouts[0])
    first.shapes.title.text = "Mẫu chuyển đổi PDF"
    first.placeholders[1].text = BODY
    second = deck.slides.add_slide(deck.slide_layouts[5])
    second.shapes.title.text = "PPTX-SLIDE-2"
    second.shapes.add_picture(str(OUT / "embedded-photo.jpg"), Inches(1), Inches(2), width=Inches(4))
    deck.save(OUT / "office-input.pptx")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dejavu_directory", type=Path, help="Directory with DejaVuSans.ttf and LICENSE_DEJAVU")
    args = parser.parse_args()
    font = args.dejavu_directory / "DejaVuSans.ttf"
    license_text = (args.dejavu_directory / "LICENSE_DEJAVU").read_text(encoding="utf-8")
    (OUT / "LICENSE-DEJAVU.txt").write_text(
        "\n".join(line.rstrip() for line in license_text.splitlines()) + "\n", encoding="utf-8"
    )
    pdfmetrics.registerFont(TTFont("FixtureSans", str(font)))
    make_text_and_tables()
    make_text_inputs(make_images(font))
    make_office()


if __name__ == "__main__":
    main()
