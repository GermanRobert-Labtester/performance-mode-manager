#!/bin/bash
# Create a simple placeholder icon
convert -size 256x256 xc:transparent -fill "#4CAF50" -draw "circle 128,128 128,64" -fill white -draw "text 128,150 'PMM'" icon.png
