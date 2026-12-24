"""Make fake papers (invented names and numbers) that look like phone photos, to test the reader."""
import random
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

FONT_URL = "https://github.com/google/fonts/raw/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf"
FONT = Path("NotoNaskhArabic.ttf")

# name, right-to-left, lines, facts the answer must hold, words the spoken answer must not hold
PAPERS = [
    ("electricity_bill", False, ["Société Exemple Électricité", "FACTURE N° 004512", "Cliente : Mme Fatima EXEMPLE", "Consommation : 200,00 DH",
     "Taxes : 40,00 DH", "TOTAL À PAYER : 240,00 DH", "Date limite de paiement : 15/01/2027",
     "Passé ce délai, la fourniture pourra être suspendue."], ["240", "15"], []),
    ("bank_card", True, ["بنك المثال", "الدار البيضاء، 21/12/2026", "الموضوع: بطاقتكم البنكية", "السيدة المحترمة،",
     "نعلمكم أن بطاقتكم البنكية الجديدة جاهزة.", "المرجو سحبها من وكالتكم مصحوبين ببطاقة", "التعريف الوطنية قبل 20/02/2027."], ["20"], []),
    ("blood_test", False, ["Dr EXEMPLE, médecine générale", "Le 24/12/2026", "Mme Fatima EXEMPLE", "Analyses demandées :",
     "- Glycémie à jeun", "- Cholestérol total", "Se présenter au laboratoire à jeun depuis 12 h."], ["12"], []),
    ("school_meeting", True, ["مدرسة المثال الابتدائية", "دعوة", "يشرفنا دعوة أولياء التلاميذ إلى اجتماع", "يوم الخميس 14 يناير 2027",
     "على الساعة العاشرة صباحا", "بقاعة المدرسة."], ["14"], []),
    ("town_hall", True, ["جماعة المثال", "استدعاء", "المطلوب منكم الحضور إلى مكتب الحالة المدنية", "يوم الاثنين 11 يناير 2027 على الساعة التاسعة",
     "مصحوبين بالوثائق التالية:", "- البطاقة الوطنية", "- دفتر الحالة المدنية"], ["11"], []),
    ("rent_contract", False, ["CONTRAT DE BAIL", "Bailleur : M. EXEMPLE", "Locataire : Mme Fatima EXEMPLE", "Loyer mensuel : 2 500,00 DH",
     "Dépôt de garantie : 5 000,00 DH", "Durée : 1 an renouvelable", "Préavis de départ : 3 mois", "Signature :"], ["2500", "5000"], []),
    ("prescription", False, ["Dr EXEMPLE, médecine générale", "Le 24/12/2026", "ORDONNANCE", "Mme Fatima EXEMPLE", "1) EXEMPLINE 500 mg",
     "1 comprimé 3 fois par jour pendant 7 jours"], [], ["500", "3", "7"]),
    ("unreadable", False, ["Société Exemple Eau", "FACTURE", "TOTAL À PAYER : 187,00 DH", "Date limite : 09/01/2027"], [], ["187"]),
]


def font(size):
    if not FONT.exists():
        urllib.request.urlretrieve(FONT_URL, FONT)
    return ImageFont.truetype(str(FONT), size)


def make_paper(name, rtl, lines, seed):
    rng = random.Random(seed)
    page = Image.new("RGB", (1000, 1350), "#fbfaf6")
    draw = ImageDraw.Draw(page)
    y = 90
    for i, line in enumerate(lines):
        text = font(46 if i == 0 else 38)
        position = (920, y) if rtl else (80, y)
        draw.text(position, line, fill="#23252b", font=text, anchor="ra" if rtl else "la",
                  direction="rtl" if rtl else "ltr", language="ar" if rtl else "fr")
        y += 120 if i == 0 else 92
    photo = Image.new("RGB", (1200, 1600), "#7a6552")                    # the table under the paper
    turned = page.convert("RGBA").rotate(rng.uniform(-5, 5), expand=True, resample=Image.BICUBIC)
    photo.paste(turned, ((1200 - turned.width) // 2, (1600 - turned.height) // 2), turned)
    photo = ImageEnhance.Brightness(photo).enhance(rng.uniform(0.7, 0.95))
    blur = 16 if name == "unreadable" else rng.uniform(0.6, 1.4)
    return photo.filter(ImageFilter.GaussianBlur(blur))


def make_all(folder="papers"):
    Path(folder).mkdir(exist_ok=True)
    for seed, (name, rtl, lines, _, _) in enumerate(PAPERS):
        make_paper(name, rtl, lines, seed).save(f"{folder}/{name}.jpg", quality=82)
