from PIL import Image,ImageOps,ImageDraw
from pathlib import Path
p=Path(__file__).resolve().parent.parent
items=['overview','agent-picker','roles','editor','knowledge','canvas','users','chat','logs','tool','retrieval','grants','workflows','resources','matrix','tools','monitoring','login']
for mode in ['dark','light']:
 out=Image.new('RGB',(1440,6*254),'#363D4D')
 for i,a in enumerate(items):
  im=Image.open(p/'screens'/f'{a}-{mode}.png'); im.thumbnail((472,236));out.paste(im,(4+i%3*480,4+i//3*254))
  ImageDraw.Draw(out).text((8+i%3*480,239+i//3*254),a,fill='white')
 out.save(p/f'{mode}.jpg',quality=93)
