# Objects: draw a family

Household objects help older people recognise an entry and make the app a pleasure to look at. They only work as a family. One odd object makes the whole set look like clip art.

## Fix the scene first

Write one sheet and use it for every object:

| Setting | Decide |
| --- | --- |
| Camera | one angle for all, with exact values |
| Light | one direction, with the same soft fill |
| Ground | one line that every object touches, with a contact shadow |
| Scale | relative sizes that feel right. A scooter is bigger than a router. Small objects may grow, but keep the order |
| Material and color | a short palette from the look, and how shiny things are |
| Detail | the smallest detail that survives at the smallest size used |
| Canvas | one size, with the same margins |

A working scene with a bill, a vehicle and an appliance is in [scripts/objects.py](../scripts/objects.py), and [scripts/pack.py](../scripts/pack.py) trims the pictures and saves two sizes. Copy both into your work, take the colors from the look, and add objects:

```bash
python3.13 -m venv /tmp/blender && . /tmp/blender/bin/activate
pip install bpy==5.3.1 pillow==13.0.0   # Blender without its window, about 900 MB. This version needs Python 3.13
python objects.py raw 720 48 && python pack.py raw pictures
```

## Choose the way to make them

Try two ways on the same three objects, one bill, one vehicle and one appliance. Compare the results at real size, then use one way for everything.

| Way | Good for | Watch out for |
| --- | --- | --- |
| Simple 3D scene from a script, rendered to pictures | the same camera and light for free, dark theme by changing the light | parts that float or intersect, so look at each from two angles |
| A kit of shared shapes in SVG | small files, sharp at any size | models draw complex SVG badly, so keep to simple shapes |
| A licensed illustration set | even quality | the license must allow use in an AGPL app, and gaps must be filled in the same style |

Never take a picture from the web without a license that allows our use. Record the source and license of every asset beside it. Avoid brand logos and shapes that identify one maker's product.

## Draw one object

1. **Silhouette first,** filled with one flat color. A stranger must recognise it. If not, change the shape, because detail will not help.
2. **Two or three features** that make it that thing, such as the meter window and dial of an electricity meter.
3. **Light:** a light side, a middle and a dark side, plus the contact shadow. One flat fill for each shape looks unfinished.
4. **Check the underside.** Anything below an object that touches the ground reads as legs, such as pipes under an air conditioner.
5. **Stop.** Remove details until it hurts.

Change drawings in small, named steps and render after each. Endless revision rarely saves a weak drawing, so after three tries start again with another shape or another way.

## Judge the family

- Put all objects on one contact sheet at the size used, in light and dark, and again at the smallest size.
- Cover the labels. Name each object. Any wrong answer is a failure.
- Find the one that does not belong, and fix that one.
- Blur the sheet. Do all objects have about the same weight?
- Every object needs a text label in the app, and a neutral object must exist for things without a drawing.
