package com.hirocchin.vivarioaxie

import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class JarvisTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = Tile.STATE_ACTIVE
            label = "Jarvis"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        NotificationHelper.showQuickPrompt(applicationContext)
    }
}
