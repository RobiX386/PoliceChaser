import RAPIER from '@dimforge/rapier3d-compat';

export interface BodyTag {
  kind: 'ground' | 'building' | 'player' | 'suspect' | 'traffic' | 'destructible';
  id: string;
}

export class PhysicsWorld {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly eventQueue: RAPIER.EventQueue;
  private colliderTags = new Map<number, BodyTag>();

  private constructor(rapier: typeof RAPIER) {
    this.rapier = rapier;
    this.world = new rapier.World({ x: 0, y: -22, z: 0 });
    this.eventQueue = new rapier.EventQueue(true);

    // Infinite flat ground collider at y = 0
    const groundDesc = rapier.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0);
    const groundBody = this.world.createRigidBody(groundDesc);
    const groundCol = rapier.ColliderDesc.cuboid(500, 0.5, 500)
      .setFriction(0.02)
      .setRestitution(0.0);
    const collider = this.world.createCollider(groundCol, groundBody);
    this.colliderTags.set(collider.handle, { kind: 'ground', id: 'ground' });
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld(RAPIER);
  }

  registerTag(colliderHandle: number, tag: BodyTag): void {
    this.colliderTags.set(colliderHandle, tag);
  }

  removeVehicleBody(body: RAPIER.RigidBody, collider: RAPIER.Collider): void {
    this.colliderTags.delete(collider.handle);
    this.world.removeRigidBody(body);
  }

  getTag(colliderHandle: number): BodyTag | undefined {
    return this.colliderTags.get(colliderHandle);
  }

  createStaticBox(
    id: string,
    kind: 'building' | 'destructible',
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(x, y, z);
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(hx, hy, hz)
      .setRestitution(0.25)
      .setFriction(0.15);
    const collider = this.world.createCollider(colDesc, body);
    this.colliderTags.set(collider.handle, { kind, id });
    return { body, collider };
  }

  createVehicleBody(
    id: string,
    kind: 'player' | 'suspect' | 'traffic',
    x: number,
    z: number,
    width: number,
    height: number,
    length: number,
    mass: number,
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(x, height * 0.5 + 0.05, z)
      .setLinearDamping(0.25)
      .setAngularDamping(3.2)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(bodyDesc);
    // Lock Pitch & Roll and vertical Y bounce so arcade vehicles glide smoothly without ground chatter
    body.setEnabledRotations(false, true, false, true);
    body.setEnabledTranslations(true, false, true, true);

    const colDesc = this.rapier.ColliderDesc.cuboid(width * 0.5, height * 0.45, length * 0.5)
      .setDensity(mass)
      .setFriction(0.02)
      .setRestitution(0.32)
      .setActiveEvents(this.rapier.ActiveEvents.COLLISION_EVENTS);

    const collider = this.world.createCollider(colDesc, body);
    this.colliderTags.set(collider.handle, { kind, id });
    return { body, collider };
  }

  step(dt: number, onCollision: (a: BodyTag, b: BodyTag) => void): void {
    this.world.timestep = dt;
    this.world.step(this.eventQueue);

    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const t1 = this.colliderTags.get(h1);
      const t2 = this.colliderTags.get(h2);
      if (t1 && t2) {
        onCollision(t1, t2);
      }
    });
  }
}
