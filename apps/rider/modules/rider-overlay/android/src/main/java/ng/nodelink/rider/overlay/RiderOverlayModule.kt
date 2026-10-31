package ng.nodelink.rider.overlay

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Floating app icon shown over other apps while NodeLink Rider is in the
 * background (the "Bolt bubble"). JS only flips it on/off; showing when the
 * app leaves the screen and hiding when it returns is handled here.
 */
class RiderOverlayModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RiderOverlay")

    Function("canDrawOverlays") {
      Settings.canDrawOverlays(context)
    }

    Function("openPermissionSettings") {
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${context.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    // Pill under the icon: `text` as-is, or — when deadlineAtMs > 0 — a
    // countdown to it ("1h 05m left" / "12m late") kept ticking natively.
    // Null text and 0 clear it.
    Function("setStatus") { text: String?, deadlineAtMs: Double ->
      OverlayBubble.setStatus(text, deadlineAtMs.toLong())
    }

    Function("setEnabled") { enabled: Boolean ->
      OverlayBubble.enabled = enabled
      if (!enabled) OverlayBubble.hide()
    }

    OnActivityEntersBackground {
      appContext.reactContext?.let { OverlayBubble.show(it.applicationContext) }
    }

    OnActivityEntersForeground {
      OverlayBubble.hide()
    }

    // Swiped away from recents ("Close all"): the location service keeps the
    // process alive, so the bubble would otherwise outlive the closed app.
    OnActivityDestroys {
      OverlayBubble.hide()
    }

    OnDestroy {
      OverlayBubble.hide()
    }
  }
}
