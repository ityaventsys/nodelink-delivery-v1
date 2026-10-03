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
import kotlin.math.abs

/**
 * The bubble itself: a round, draggable app icon in a system overlay window.
 * Tap returns to the app; a drag moves it and it snaps to the nearest edge.
 * All window work is posted to the main thread.
 */
object OverlayBubble {
  private const val SIZE_DP = 56
  private const val EDGE_MARGIN_DP = 8

  @Volatile
  var enabled = false

  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var lastX: Int? = null
  private var lastY: Int? = null

  fun show(context: Context) {
    main.post {
      if (!enabled || view != null || !Settings.canDrawOverlays(context)) return@post

      val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val metrics = context.resources.displayMetrics
      val size = (SIZE_DP * metrics.density).toInt()
      val margin = (EDGE_MARGIN_DP * metrics.density).toInt()

      val bubble = ImageView(context).apply {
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

      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      } else {
        @Suppress("DEPRECATION")
        WindowManager.LayoutParams.TYPE_PHONE
      }
      val params = WindowManager.LayoutParams(
        size,
        size,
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
      } catch (_: Exception) {
        // Permission revoked between the check and the add — stay hidden.
      }
    }
  }

  fun hide() {
    main.post {
      val current = view ?: return@post
      view = null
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
            val onLeft = params.x + size / 2 < metrics.widthPixels / 2
            params.x = if (onLeft) margin else metrics.widthPixels - size - margin
            params.y = params.y.coerceIn(margin, metrics.heightPixels - size - margin)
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
