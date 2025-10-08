import { env } from "@/config/env"
import { useMqttConnection } from "./useMqttConnection"
import { useWebSocketConnection } from "./useWebSocketConnection"
import { useDeviceOnlineStatus } from "./useDeviceOnlineStatus"
import { useAlertSystem } from "./useAlertSystem"
import type { ControlCommand } from "@/types"

export function useRealtimeConnection() {
  const mqttHook = useMqttConnection()
  const wsHook = useWebSocketConnection()

  // Always run these hooks for monitoring
  useDeviceOnlineStatus()
  const alertSystem = useAlertSystem()

  // Determine which connection to use based on config
  const activeConnection = mqttHook

  const toggleLed = (deviceId: string, currentState: boolean) => {
    const command: ControlCommand = {
      command: currentState ? "LED_OFF" : "LED_ON",
      value: !currentState,
      ts: Date.now(),
    }

    return mqttHook.publishControl(deviceId, command)
  }

  const setLed = (deviceId: string, state: boolean) => {
    const command: ControlCommand = {
      command: state ? "LED_ON" : "LED_OFF",
      value: state,
      ts: Date.now(),
    }

    return mqttHook.publishControl(deviceId, command)
  }

  const setMotor = (deviceId: string, state: "on" | "off" | "reverse") => {
    const commandMap = {
      on: "MOTOR_ON",
      off: "MOTOR_OFF",
      reverse: "MOTOR_REVERSE",
    } as const

    const command: ControlCommand = {
      command: commandMap[state],
      value: state !== "off",
      ts: Date.now(),
    }

    return mqttHook.publishControl(deviceId, command)
  }

  return {
    // Connection control
    connect: activeConnection.connect,
    disconnect: activeConnection.disconnect,
    isConnected: activeConnection.isConnected,
    connectionMode: env.CONNECTION_MODE,

    // Device control
    toggleLed,
    setLed,
    setMotor,

    // Alert system
    unacknowledgedAlerts: alertSystem.unacknowledgedAlerts,
    evaluateAlert: alertSystem.evaluateAlert,
  }
}
