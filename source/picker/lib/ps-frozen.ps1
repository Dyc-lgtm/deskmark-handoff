# ps-frozen.ps1 -- the FROZEN frame's pure geometry and painting: hit-testing, box clamping, the annotation
# card's avoidance search, and the draw pass (freeze image -> dim outside -> red frame -> grips -> labels).
# Why a separate file: freeze.ps1 holds the window, the controls and the flow; splitting the maths here keeps
# both under the 400-line red line and lets the live leg cross-check the numbers against the same functions.
# These functions touch no window state -- everything they need is passed in, so a test can call them cold.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.

function Get-DeskMarkOverlapPx {
    # Area in square pixels; 0 means the two rectangles do not touch at all. This is the number the
    # acceptance rule "the card never covers the box" is judged on -- an estimate is not evidence.
    param($a, $b)
    if (-not $a -or -not $b) { return 0 }
    $ox = [Math]::Max(0, [Math]::Min(([int]$a.x + [int]$a.w), ([int]$b.x + [int]$b.w)) - [Math]::Max([int]$a.x, [int]$b.x))
    $oy = [Math]::Max(0, [Math]::Min(([int]$a.y + [int]$a.h), ([int]$b.y + [int]$b.h)) - [Math]::Max([int]$a.y, [int]$b.y))
    return [int]($ox * $oy)
}

function Test-DeskMarkInsideWork {
    param($r, $wa)
    if (-not $r -or -not $wa) { return $false }
    return ([int]$r.x -ge [int]$wa.x) -and ([int]$r.y -ge [int]$wa.y) -and (([int]$r.x + [int]$r.w) -le ([int]$wa.x + [int]$wa.w)) -and (([int]$r.y + [int]$r.h) -le ([int]$wa.y + [int]$wa.h))
}

function Get-DeskMarkClampBox {
    # Keeps the box inside the covered area and >= the minimum size, so a drag can never produce a 0x0 target.
    # Local names never differ from a parameter only by case: PS variables are case-INSENSITIVE, so `$w = $W`
    # silently overwrites the argument (the bug class gate rule DM-019 was built to catch).
    param([int]$X, [int]$Y, [int]$W, [int]$H, $cover, [int]$Lo = 1)
    $lo = [Math]::Max(1, [int]$Lo)
    $bw = [Math]::Max($lo, [int]$W)
    $bh = [Math]::Max($lo, [int]$H)
    $maxW = [Math]::Max(1, [int]$cover.w - 2)
    $maxH = [Math]::Max(1, [int]$cover.h - 2)
    $bw = [Math]::Min($bw, $maxW)
    $bh = [Math]::Min($bh, $maxH)
    $bx = [int]$X
    $by = [int]$Y
    if ($bx -lt [int]$cover.x) { $bx = [int]$cover.x }
    if ($by -lt [int]$cover.y) { $by = [int]$cover.y }
    if (($bx + $bw) -gt ([int]$cover.x + $maxW)) { $bx = [int]$cover.x + $maxW - $bw }
    if (($by + $bh) -gt ([int]$cover.y + $maxH)) { $by = [int]$cover.y + $maxH - $bh }
    return [ordered]@{ x = [int]$bx; y = [int]$by; w = [int]$bw; h = [int]$bh }
}

function Get-DeskMarkResizeBox {
    param($from, [int]$Handle, [int]$Sx, [int]$Sy)
    # Handles: 0 TL, 1 TR, 2 BL, 3 BR, 4 T, 5 B, 6 L, 7 R. Corners move two edges, edges move one.
    $l = [int]$from.x
    $t = [int]$from.y
    $r = [int]($from.x + $from.w)
    $bt = [int]($from.y + $from.h)
    if ($Handle -eq 0 -or $Handle -eq 2 -or $Handle -eq 6) { $l = [int]$Sx }
    if ($Handle -eq 1 -or $Handle -eq 3 -or $Handle -eq 7) { $r = [int]$Sx }
    if ($Handle -eq 0 -or $Handle -eq 1 -or $Handle -eq 4) { $t = [int]$Sy }
    if ($Handle -eq 2 -or $Handle -eq 3 -or $Handle -eq 5) { $bt = [int]$Sy }
    return [ordered]@{
        x = [int]([Math]::Min($l, $r))
        y = [int]([Math]::Min($t, $bt))
        w = [int]([Math]::Abs($r - $l) + 1)
        h = [int]([Math]::Abs($bt - $t) + 1)
    }
}

function Get-DeskMarkHandleHit {
    param($box, [int]$Sx, [int]$Sy, [int]$Unit)
    # 12 logical px of grip, doubled because a hit must feel grabbable before the pointer is exactly on it.
    $grab = 12 * [Math]::Max(1, [int]$Unit)
    $bx = [int]$box.x
    $by = [int]$box.y
    $bw = [int]$box.w
    $bh = [int]$box.h
    $cx = [int]($bx + [Math]::Floor($bw / 2))
    $cy = [int]($by + [Math]::Floor($bh / 2))
    $xr = [int]($bx + $bw)
    $yb = [int]($by + $bh)
    $gx = @($bx, $xr, $bx, $xr, $cx, $cx, $bx, $xr)
    $gy = @($by, $by, $yb, $yb, $by, $yb, $cy, $cy)
    for ($i = 0; $i -lt 8; $i++) {
        if ([Math]::Abs($Sx - [int]$gx[$i]) -le $grab -and [Math]::Abs($Sy - [int]$gy[$i]) -le $grab) { return $i }
    }
    return -1
}

function Get-DeskMarkCardSpot {
    # The avoidance search: below -> above -> right -> left -> screen corner. Legal = fully inside the
    # monitor's work area AND zero overlap with the box. When no legal spot exists (the box eats the screen)
    # the caller still needs an answer plus the truth that we had to force it, so 'forced' rides along.
    param($box, $wa, [int]$CardW, [int]$CardH, [int]$Gap = 12)
    $bx = [int]$box.x
    $by = [int]$box.y
    $bw = [int]$box.w
    $bh = [int]$box.h
    $gapPx = [Math]::Max(4, [int]$Gap)
    $candX = @($bx, $bx, ($bx + $bw + $gapPx), ($bx - $gapPx - $CardW), ([int]$wa.x + [int]$wa.w - $CardW - 16))
    $candY = @(($by + $bh + $gapPx), ($by - $gapPx - $CardH), $by, $by, ([int]$wa.y + [int]$wa.h - $CardH - 16))
    for ($i = 0; $i -lt $candX.Count; $i++) {
        $cand = [ordered]@{ x = [int]$candX[$i]; y = [int]$candY[$i]; w = [int]$CardW; h = [int]$CardH }
        if (-not (Test-DeskMarkInsideWork $cand $wa)) { continue }
        if ((Get-DeskMarkOverlapPx $cand $box) -gt 0) { continue }
        $cand.forced = $false
        return $cand
    }
    $fx = [Math]::Max([int]$wa.x, [Math]::Min([int]([int]$wa.x + [int]$wa.w - $CardW - 16), ($bx + $bw + $gap)))
    $fy = [Math]::Max([int]$wa.y, [Math]::Min([int]([int]$wa.y + [int]$wa.h - $CardH - 16), $by))
    return [ordered]@{ x = [int]$fx; y = [int]$fy; w = [int]$CardW; h = [int]$CardH; forced = $true }
}

function Get-DeskMarkTextFlags {
    # 5.1 cannot pick an overload from the string 'TopLeft, SingleLine' -- it dies with an ambiguous-overload
    # error inside the Paint handler, which surfaces as a .NET error dialog over the user's screen (live 12-27).
    return [System.Windows.Forms.TextFormatFlags]::TopLeft -bor [System.Windows.Forms.TextFormatFlags]::SingleLine
}

function Render-DeskMarkFreeze {
    # Draw order is the contract: real pixels first, then the dim (so the interior stays crisp), then the
    # frame and grips, then the two text plates. $st carries the brushes because a pen must not be rebuilt
    # on every paint tick.
    param($g, $st)
    $cover = $st.cover
    $box = $st.box
    $unit = [Math]::Max(1, [int]$st.unit)
    if ($st.pngOk -and $st.img) { $g.DrawImage($st.img, 0, 0, [int]$cover.w, [int]$cover.h) }
    $cx = [int]$box.x - [int]$cover.x
    $cy = [int]$box.y - [int]$cover.y
    $cw = [int]$box.w
    $ch = [int]$box.h
    $sw = [int]$cover.w
    $sh = [int]$cover.h
    $g.FillRectangle($st.dim, 0, 0, $sw, $cy)
    $g.FillRectangle($st.dim, 0, ($cy + $ch), $sw, ($sh - $cy - $ch))
    $g.FillRectangle($st.dim, 0, $cy, $cx, $ch)
    $g.FillRectangle($st.dim, ($cx + $cw), $cy, ($sw - $cx - $cw), $ch)
    $g.DrawRectangle($st.pen, ($cx - 1), ($cy - 1), ($cw + 1), ($ch + 1))
    $gs = 12 * $unit
    $half = [int]($gs / 2)
    $mx = [int]($cx + [Math]::Floor($cw / 2))
    $my = [int]($cy + [Math]::Floor($ch / 2))
    $gx = @($cx, ($cx + $cw), $cx, ($cx + $cw), $mx, $mx, $cx, ($cx + $cw))
    $gy = @($cy, $cy, ($cy + $ch), ($cy + $ch), $cy, ($cy + $ch), $my, $my)
    for ($i = 0; $i -lt 8; $i++) {
        $px = [int]$gx[$i] - $half
        $py = [int]$gy[$i] - $half
        $g.FillRectangle($st.gripFill, $px, $py, $gs, $gs)
        $g.DrawRectangle($st.gripPen, $px, $py, $gs, $gs)
    }
    if ($cw -gt 110 -and $ch -gt 40) {
        $label = [string]$cw + ' x ' + [string]$ch
        $meas = [System.Windows.Forms.TextRenderer]::MeasureText($label, $st.txtFont)
        $pw = [int]$meas.Width + 14
        $ph = [int]$meas.Height + 8
        $px = ($cx + $cw) - $pw - 4
        $py = ($cy + $ch) - $ph - 4
        $plateRect = New-Object System.Drawing.Rectangle($px, $py, $pw, $ph)
        $g.FillRectangle($st.plate, $px, $py, $pw, $ph)
        [System.Windows.Forms.TextRenderer]::DrawText($g, $label, $st.txtFont, [System.Drawing.Color]::White, $plateRect, (Get-DeskMarkTextFlags))
    }
    if ($st.warn) {
        $measW = [System.Windows.Forms.TextRenderer]::MeasureText([string]$st.warn, $st.sumFont)
        $ww = [int]$measW.Width + 20
        $wh = [int]$measW.Height + 12
        $wx = [Math]::Max(0, $cx)
        $wy = [Math]::Max(0, ($cy - $wh - 8))
        $warnRect = New-Object System.Drawing.Rectangle($wx, $wy, $ww, $wh)
        $g.FillRectangle($st.plate, $wx, $wy, $ww, $wh)
        [System.Windows.Forms.TextRenderer]::DrawText($g, [string]$st.warn, $st.sumFont, [System.Drawing.Color]::FromArgb(255, 220, 120, 120), $warnRect, (Get-DeskMarkTextFlags))
    }
}
