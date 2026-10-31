package ng.nodelink.rider.overlay

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/**
 * The bubble itself: a round, draggable app icon in a system overlay window,
 * with an optional status pill under it (the held job's time left or ETA —
 * set from JS with setStatus). Tap returns to the app; a drag moves it and it
 * snaps to the nearest edge. All window work is posted to the main thread.
 */
object OverlayBubble {
  private const val SIZE_DP = 56
  private const val EDGE_MARGIN_DP = 8
  private const val TICK_MS = 30_000L
  private const val GREEN = 0xFF008751.toInt()
  private const val RED = 0xFFDC2626.toInt()

  @Volatile
  var enabled = false

  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var pill: TextView? = null
  private var lastX: Int? = null
  private var lastY: Int? = null

  // Status from JS. With a deadline the pill counts down here, every
  // TICK_MS, so it stays right while JS gets no location fixes.
  private var statusText: String? = null
  private var deadlineAtMs = 0L
  private val ticker = object : Runnable {
    override fun run() {
      renderPill()
      if (view != null && deadlineAtMs > 0) main.postDelayed(this, TICK_MS)
    }
  }

  fun setStatus(text: String?, deadlineAt: Long) {
    main.post {
      statusText = text?.takeIf { it.isNotBlank() }
      deadlineAtMs = if (deadlineAt > 0) deadlineAt else 0L
      main.removeCallbacks(ticker)
      ticker.run()
    }
  }

  /** "1h 05m left" / "12m left" / "40m late" — same units as the hourly push. */
  private fun countdown(now: Long): Pair<String, Boolean> {
    val diffMin = (deadlineAtMs - now) / 60_000L
    val late = diffMin < 0
    val mins = abs(diffMin)
    val text = if (mins >= 60) "${mins / 60}h ${"%02d".format(mins % 60)}m" else "${mins}m"
    return Pair(if (late) "$text late" else "$text left", late)
  }

  private fun renderPill() {
    val target = pill ?: return
    val (text, late) = if (deadlineAtMs > 0) countdown(System.currentTimeMillis()) else Pair(statusText, false)
    if (text == null) {
      target.visibility = View.GONE
      return
    }
    target.text = text
    (target.background as? GradientDrawable)?.setColor(if (late) RED else GREEN)
    target.visibility = View.VISIBLE
  }

  fun show(context: Context) {
    main.post {
      if (!enabled || view != null || !Settings.canDrawOverlays(context)) return@post

      val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val metrics = context.resources.displayMetrics
      val size = (SIZE_DP * metrics.density).toInt()
      val margin = (EDGE_MARGIN_DP * metrics.density).toInt()

      val icon = ImageView(context).apply {
        setImageDrawable(context.packageManager.getApplicationIcon(context.packageName))
        scaleType = ImageView.ScaleType.CENTER_CROP
        background = GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(Color.BLACK)
        }
        foreground = GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(Color.TRANSPARENT)
          setStroke((2 * metrics.density).toInt(), Color.WHITE)
        }
        outlineProvider = ViewOutlineProvider.BACKGROUND
        clipToOutline = true
      }

      val label = TextView(context).apply {
        textSize = 11f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(Color.WHITE)
        maxLines = 1
        val padH = (7 * metrics.density).toInt()
        val padV = (2 * metrics.density).toInt()
        setPadding(padH, padV, padH, padV)
        background = GradientDrawable().apply {
          cornerRadius = 10 * metrics.density
          setColor(GREEN)
          setStroke((1.5f * metrics.density).toInt(), Color.WHITE)
        }
        visibility = View.GONE
      }

      // Icon on top, the pill overlapping its bottom edge.
      val bubble = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        addView(icon, LinearLayout.LayoutParams(size, size))
        addView(
          label,
          LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
          ).apply { topMargin = -(10 * metrics.density).toInt() }
        )
      }

      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      } else {
        @Suppress("DEPRECATION")
        WindowManager.LayoutParams.TYPE_PHONE
      }
      val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.WRAP_CONTENT,
        type,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
        PixelFormat.TRANSLUCENT
      ).apply {
        gravity = Gravity.TOP or Gravity.START
        x = lastX ?: (metrics.widthPixels - size - margin)
        y = lastY ?: (metrics.heightPixels / 3)
      }

      attachTouch(context, wm, bubble, params, size, margin)

      try {
        wm.addView(bubble, params)
        view = bubble
        pill = label
        main.removeCallbacks(ticker)
        ticker.run()
        // Keep a pill wider than the icon on screen at the right edge.
        bubble.post {
          val maxX = metrics.widthPixels - bubble.width - margin
          if (bubble.width > 0 && params.x > maxX) {
            params.x = maxX
            update(wm, bubble, params)
          }
        }
      } catch (_: Exception) {
        // Permission revoked between the check and the add — stay hidden.
      }
    }
  }

  fun hide() {
    main.post {
      main.removeCallbacks(ticker)
      val current = view ?: return@post
      view = null
      pill = null
      try {
        val wm = current.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        wm.removeView(current)
      } catch (_: Exception) {
      }
    }
  }

  @SuppressLint("ClickableViewAccessibility")
  private fun attachTouch(
    context: Context,
    wm: WindowManager,
    bubble: View,
    params: WindowManager.LayoutParams,
    size: Int,
    margin: Int
  ) {
    val slop = ViewConfiguration.get(context).scaledTouchSlop
    var downRawX = 0f
    var downRawY = 0f
    var startX = 0
    var startY = 0
    var dragging = false

    bubble.setOnTouchListener { _, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          downRawX = event.rawX
          downRawY = event.rawY
          startX = params.x
          startY = params.y
          dragging = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = (event.rawX - downRawX).toInt()
          val dy = (event.rawY - downRawY).toInt()
          if (!dragging && (abs(dx) > slop || abs(dy) > slop)) dragging = true
          if (dragging) {
            params.x = startX + dx
            params.y = startY + dy
            update(wm, bubble, params)
          }
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          if (dragging) {
            val metrics = context.resources.displayMetrics
            // The pill can make the bubble wider/taller than the icon.
            val w = bubble.width.takeIf { it > 0 } ?: size
            val h = bubble.height.takeIf { it > 0 } ?: size
            val onLeft = params.x + w / 2 < metrics.widthPixels / 2
            params.x = if (onLeft) margin else metrics.widthPixels - w - margin
            params.y = params.y.coerceIn(margin, metrics.heightPixels - h - margin)
            update(wm, bubble, params)
            lastX = params.x
            lastY = params.y
          } else if (event.action == MotionEvent.ACTION_UP) {
            openApp(context)
          }
          true
        }
        else -> false
      }
    }
  }

  private fun update(wm: WindowManager, bubble: View, params: WindowManager.LayoutParams) {
    try {
      wm.updateViewLayout(bubble, params)
    } catch (_: Exception) {
    }
  }

  private fun openApp(context: Context) {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(intent)
    } catch (_: Exception) {
    }
  }
}
