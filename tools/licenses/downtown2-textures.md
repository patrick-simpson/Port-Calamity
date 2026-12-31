# Main Street's four big buildings (downtown2_*.webp)

**Colour and relief (`downtown2_c`, `_n`, `_s`):** self-made. `tools/blender/downtown2_sheet.py` paints every stone, brick, board, door, sign
and poster from numbers. No photograph, scan or downloaded picture is in it.
**Occlusion and lamplight (`downtown2_o`, `_p`, `_l`, `_k`):** self-made. Baked in Blender from the models by `tools/blender/downtown2.py`.
**Lettering:** the words are our own. They are drawn with Georgia and Bahnschrift, the fonts installed with Windows, and only the drawn letters
are in the pictures and the models. No font file is shipped or kept in this repository. `buildings.py`, `campus.py` and `casino.py` draw their
signs in the same way with Windows fonts. To have only free fonts, change the font names in those scripts and run them again.
