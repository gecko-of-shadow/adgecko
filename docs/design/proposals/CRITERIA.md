# How the directions are judged

Fixed on 2026-12-23, before anything was drawn. Today's version (0.3.32) is
measured the same way.

## Must pass (one failure and a direction is out)

- No new permission, web font, remote file, inline script or inline style.
- Every popup state fits in 600 px of height, the most Chrome gives a popup.
- No shield, animation, mood icon, tour or "ads snapped" counter.
- The gecko head of concept E keeps its shape.

## Points (1 to 5 each)

| # | Criterion | Weight | How it is measured | 5 points | 3 points | 1 point |
|---|---|---|---|---|---|---|
| 1 | Clicks per task | 15 | Sum of the eight tasks below, normal path, from a closed popup, counted by a script that really clicks | 35 % fewer than today | about the same | 20 % more or worse |
| 2 | Status at a glance | 20 | Blind test: readers who do not know the project say from one picture whether ads are blocked, sharp and blurred. Also the share of the picture that differs between "protected" and "allowed" | all right, also blurred | all right when sharp | wrong when sharp |
| 3 | Reading load | 15 | Words in six popup states and on the settings page as it opens, and the number of technical words | half of today or less | about the same | more |
| 4 | Accessibility | 20 | Ten checks, listed below. Points = passed checks / 2 | 10 of 10 | 6 of 10 | 2 of 10 |
| 5 | Fit with the owner's rules and picked pictures | 20 | Checked rule by rule by an independent reviewer, not by the designer | no rule broken | one rule broken for a stated reason | several broken |
| 6 | Effort and risk to build | 10 | Files and pinned tests to change, new steps in the popup's logic | style and words only | new markup, same logic | new logic and new storage |

Total = weighted average, out of 5.

## The eight tasks

1. See that it works.
2. Fix a broken site (the first step helps).
3. Allow a site, then undo that.
4. Allow a blocked pop-up.
5. Find an allowed site and remove it.
6. Find out why something was blocked.
7. Change the look.
8. Turn on script control for all sites in Firefox.

## The ten accessibility checks

1. Text contrast at least 4.5 : 1, in every state, also under the mouse.
2. Edges of controls and state marks at least 3 : 1.
3. The keyboard focus is always visible.
4. Every control can be reached and used with the keyboard, in reading order.
5. Every control has a name and says its state to a screen reader.
6. Every target is at least 24 x 24 px.
7. At 200 % zoom the status and the main action show without scrolling
   (300 CSS px of height).
8. The settings page has no sideways scroll at 320 px.
9. No state is shown by colour alone.
10. With forced colours (Windows high contrast) the states and the main button
    still differ.

## What this cannot show

Nobody but the designer and software has used the mockups. The blind test uses
AI readers as a stand-in for people, so it can find a bad design but cannot prove
a good one.
