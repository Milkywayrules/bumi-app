# Hi-fi: finish the picked structure

## Order of work

1. **Make one thing lead.** Take the first thing from the brief and give it the most size, contrast or space. Then make its neighbours quieter. That usually works better than making it louder.
2. **Set the type roles.** Few and clearly different: for example a title, an entry, a detail. Two sizes that are almost equal look like a mistake. Amounts and dates use figures of equal width.
3. **Set the space.** One scale in steps of 4 px. Less space inside a group than between groups. More space above a heading than below it.
4. **Set the color.** One leading hue, greys tinted with it, and meaning colors only where they mean something. If every entry carries a colored label, none is urgent. "Fine" can be silent.
5. **Carry the look through the whole screen,** down to the last row, the form, the empty state and the dark theme. The lower half must belong to the same world as the header.
6. **Match icons and drawings.** Same weight and corner. If the line icons fight the object drawings, use the drawings small or drop the icons.
7. **Write each brief line's place** on the screen. A decision that cannot be pointed at in the render is not done.

## Floor

| What | At least |
| --- | --- |
| Main text | 16 px, and usable when enlarged to 200% |
| Targets | 48 px with 8 px between them, more for the main action. Under 44 px needs a reason, and under 24 px fails |
| Text contrast | 4.5 to 1, large text 3 to 1 |
| Controls, focus ring, meaningful parts of pictures | 3 to 1 |
| Icons that act or carry meaning | a visible word next to them |
| Status | never color alone |
| Input text | 16 px, or iPhones zoom in |
| Dark theme | designed, not inverted: raised surfaces are lighter, colors less saturated |

Phones first: safe areas at the notch and the home bar, main action within reach of a thumb, nothing hidden behind a sticky bar.

## Before you show it

Render at 390 and 1280 px, light and dark, and look at four versions of the picture: normal, blurred, grey, and as a small thumbnail. The first thing from the brief must win in all of them. Then run `kabumi-check-design`.
