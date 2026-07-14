from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# Create a 128x128 image with blue background
img = Image.new('RGB', (128, 128), color='#1a73e8')
d = ImageDraw.Draw(img)

# Try to load Arial font, fallback to default
try:
    font = ImageFont.truetype('arial.ttf', 60)
except OSError:
    # Use larger default font
    font = ImageFont.load_default()

# Draw "GP" text in white
d.text((64, 64), 'GP', fill='white', anchor='mm', font=font)

# Save the icon
output_path = Path(__file__).resolve().parent / 'icons' / '128.png'
output_path.parent.mkdir(parents=True, exist_ok=True)
img.save(output_path)
print('Icon created successfully at icons/128.png')
