import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

export interface KdsRoomPayload {
  tenantId: string;
  branchId: string;
}

/**
 * Tenant- and branch-scoped real-time Kitchen Display System (KDS) WebSocket gateway.
 * Events are strictly isolated to rooms named `tenant:{tenantId}:branch:{branchId}:kds`.
 */
@WebSocketGateway({
  namespace: '/kds',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RestaurantKdsGateway {
  @WebSocketServer()
  server?: Server;

  private roomName(tenantId: string, branchId: string): string {
    return `tenant:${tenantId}:branch:${branchId}:kds`;
  }

  @SubscribeMessage('kds:join')
  handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: KdsRoomPayload,
  ): { joined: boolean; room?: string } {
    const authTenantId = client.handshake.auth?.['tenantId'] as string | undefined;
    if (!payload?.tenantId || !payload?.branchId || authTenantId !== payload.tenantId) {
      return { joined: false };
    }
    const room = this.roomName(payload.tenantId, payload.branchId);
    void client.join(room);
    return { joined: true, room };
  }

  emitKotDispatched(tenantId: string, branchId: string, ticket: unknown): void {
    this.server?.to(this.roomName(tenantId, branchId)).emit('kot:dispatched', ticket);
  }

  emitKotStatusUpdated(tenantId: string, branchId: string, ticket: unknown): void {
    this.server?.to(this.roomName(tenantId, branchId)).emit('kot:status_updated', ticket);
  }

  emitTableUpdated(tenantId: string, branchId: string, table: unknown): void {
    this.server?.to(this.roomName(tenantId, branchId)).emit('table:updated', table);
  }
}
