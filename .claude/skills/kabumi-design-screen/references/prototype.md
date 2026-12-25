# Prototype: make it work

A prototype answers "can people do it?". The owner reviews it on a phone, so 390 px comes first and desktop second.

## What must really work

- The main path from the brief, from start to end, including the result on the first screen afterwards.
- Going back, by our button and by the browser or phone gesture. Nothing typed gets lost.
- Undo for anything that changes or removes something.
- Every visible control. If something is out of scope, remove it. A dead button wastes the test.
- State that survives a reload, and a clear way to start over.

## States to include

Offer them in a small, plain switch outside the design: normal, empty, all done, several late, twenty entries, slow connection, failed save, offline.

## Unkind data

Realistic, never random letters:

| Try | Such as |
| --- | --- |
| a long name | "Iuran pengelolaan lingkungan dan keamanan cluster" |
| a very short one | "Air" |
| two nearly equal ones | two scooters of the same model |
| a missing value | no amount yet, no due date |
| a large amount | Rp 12.500.000, and Rp 0 |
| awkward dates | the 31st, today, 47 days late, next year |
| one and many | 0, 1 and 40 entries |
| long text in the other language | switch between Indonesian and English |

Use invented people and amounts only.

## Movement

Movement shows what changed. Most changes take 150 to 300 ms, and leaving is quicker than arriving. Repeated actions respond at once. With reduced motion on, the result appears without movement. Never make a person wait for an animation.

## Test it

1. Walk the main path at 390 px by touch, by hand or with [flow.mjs](../../kabumi-check-design/SKILL.md), then with a mouse, then with only the keyboard.
2. Again with the text at 200%, and in the dark theme.
3. Watch the console, and check that nothing scrolls sideways.
4. Interrupt it: tap twice, go back halfway, turn off the network during a save.
5. Say what you tried on a real phone and what only in a browser window of phone size.

The best test is people. For a flow that matters, ask the owner whether some household members, older ones too, can try it on their own phones. Give them a task, stay quiet, and note where they stop.

Prototype code is thrown away. The app is built again from the design system.
