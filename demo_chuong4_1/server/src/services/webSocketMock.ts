import WebSocket from "ws"
import { config } from "../config"
import type { TelemetryData, ControlCommand, AckResponse, WSMessage } from "../types"
import { getDevices } from "./mqttBridge"

export class WebSocketMockService {
  private wss: WebSocket.Server | null = null
  private port: number
  private isRunning = false
  private mockDevices: Map<string, any> = new Map()
  private telemetryInterval: NodeJS.Timeout | null = null

  constructor(port: number) {
    this.port = port
    this.initializeMockDevices()
  }

  private initializeMockDevices(): void {
    const devices = getDevices()

    devices.forEach((device) => {
      this.mockDevices.set(device.id, device)
    })

    console.log(`🎭 Mock devices initialized: ${Array.from(this.mockDevices.keys()).join(", ")}`)
  }

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.wss = new WebSocket.Server({
          port: this.port,
          host: config.wsMockHost,
        })

        this.wss.on("listening", () => {
          console.log(`✅ WebSocket Mock Server listening on ${config.wsMockHost}:${this.port}`)
          this.isRunning = true
          this.startTelemetryBroadcast()
          resolve()
        })

        this.wss.on("connection", (ws: WebSocket) => {
          console.log("🔌 New WebSocket connection established")

          // Send initial device list
          this.sendDeviceList(ws)

          ws.on("message", (data: WebSocket.RawData) => {
            try {
              const message = JSON.parse(data.toString()) as WSMessage
              this.handleMessage(ws, message)
            } catch (error) {
              console.error("❌ Error parsing WebSocket message:", error)
              ws.send(
                JSON.stringify({
                  type: "error",
                  error: "Invalid message format",
                }),
              )
            }
          })

          ws.on("close", () => {
            console.log("🔌 WebSocket connection closed")
          })

          ws.on("error", (error: Error) => {
            console.error("❌ WebSocket connection error:", error)
          })
        })

        this.wss.on("error", (error: Error) => {
          console.error("❌ WebSocket Server error:", error)
          reject(error)
        })
      } catch (error) {
        console.error("❌ Failed to start WebSocket Mock Server:", error)
        reject(error)
      }
    })
  }

  private handleMessage(ws: WebSocket, message: WSMessage): void {
    console.log("📨 Received WebSocket message:", message)

    switch (message.type) {
      case "get_devices":
        this.sendDeviceList(ws)
        break

      case "control":
        this.handleControlCommand(ws, message)
        break

      default:
        console.warn(`⚠️  Unknown message type: ${message.type}`)
        ws.send(
          JSON.stringify({
            type: "error",
            error: `Unknown message type: ${message.type}`,
          }),
        )
    }
  }

  private sendDeviceList(ws: WebSocket): void {
    const deviceList = getDevices().map((device) => ({
      id: device.id,
      name: device.name,
      status: "online",
      lastSeen: device.lastSeen,
      currentData: device.currentData,
    }))

    ws.send(
      JSON.stringify({
        type: "device_list",
        data: deviceList,
      }),
    )
  }

  private handleControlCommand(ws: WebSocket, message: WSMessage): void {
    const { deviceId, data } = message

    if (!deviceId || !data) {
      ws.send(
        JSON.stringify({
          type: "error",
          error: "Missing deviceId or data in control message",
        }),
      )
      return
    }

    const device = this.mockDevices.get(deviceId)
    if (!device) {
      ws.send(
        JSON.stringify({
          type: "error",
          error: `Device ${deviceId} not found`,
        }),
      )
      return
    }

    const command = data as ControlCommand
    console.log(`🎮 Control command for ${deviceId}:`, command)

    // Update device state
    switch (command.command) {
      case "LED_ON":
        device.led = true
        break
      case "LED_OFF":
        device.led = false
        break
      case "LED_TOGGLE":
        device.led = !device.led
        break
      case "MOTOR_ON":
        device.motor = true
        break
      case "MOTOR_OFF":
        device.motor = false
        break
      case "MOTOR_REVERSE":
        device.motor = true // Motor is on but in reverse
        break
      default:
        ws.send(
          JSON.stringify({
            type: "error",
            error: `Unknown command: ${command.command}`,
          }),
        )
        return
    }

    // Send acknowledgment
    const ackResponse: AckResponse = {
      command: command.command,
      success: true,
      ts: Date.now(),
      message: `Command ${command.command} executed successfully`,
    }

    ws.send(
      JSON.stringify({
        type: "ack",
        deviceId,
        data: ackResponse,
      }),
    )

    // Broadcast updated telemetry to all clients
    this.broadcastTelemetry(deviceId)
  }

  private startTelemetryBroadcast(): void {
    this.telemetryInterval = setInterval(() => {
      const devices = getDevices()
      console.log("Broadcasting telemetry for devices: ", devices.map((d) => d.id).join(", "))
      devices.forEach((device) => {
        this.mockDevices.set(device.id, device)
        this.broadcastTelemetry(device.id)
      })
    }, 2000)
  }

  private broadcastTelemetry(deviceId: string): void {
    const device = this.mockDevices.get(deviceId)
    if (!device || !this.wss) {
      return
    }

    const telemetryData: TelemetryData = {
      ts: Date.now(),
      temperature: Math.round(device.currentData.temperature * 10) / 10, // Round to 1 decimal
      humidity: Math.round(device.currentData.humidity * 10) / 10, // Round to 1 decimal
      led: device.currentData.led,
      motor: device.currentData.motor || false,
      deviceId,
    }

    const message = JSON.stringify({
      type: "telemetry",
      deviceId,
      data: telemetryData,
    })
    console.log(`📡 Broadcasting telemetry for ${deviceId}:`, telemetryData)

    // Broadcast to all connected clients
    this.wss.clients.forEach((client: WebSocket) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message)
      }
    })
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      console.log("🛑 Stopping WebSocket Mock Server...")

      // Stop telemetry broadcast
      if (this.telemetryInterval) {
        clearInterval(this.telemetryInterval)
        this.telemetryInterval = null
      }

      if (!this.wss) {
        this.isRunning = false
        resolve()
        return
      }

      // Close all client connections
      this.wss.clients.forEach((client: WebSocket) => {
        client.close()
      })

      // Close the server
      this.wss.close(() => {
        console.log("✅ WebSocket Mock Server stopped")
        this.isRunning = false
        this.wss = null
        resolve()
      })
    })
  }

  public isServerRunning(): boolean {
    return this.isRunning
  }

  // Get mock device data for API endpoints
  public getMockDevices(): Array<{
    id: string
    name: string
    status: string
    lastSeen: number
    currentData: TelemetryData
  }> {
    return Array.from(this.mockDevices.entries()).map(([id, device]) => ({
      id,
      name: device.name,
      status: "online",
      lastSeen: Date.now(),
      currentData: {
        ts: Date.now(),
        temperature: device.temperature,
        humidity: device.humidity,
        led: device.led,
        motor: device.motor || false,
        deviceId: id,
      },
    }))
  }
}
