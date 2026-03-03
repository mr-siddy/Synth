import Dockerode from 'dockerode';
import { NANOCLAW_IMAGE, CONTAINER_PORT_START, GATEWAY_PORT } from './config.js';
import { getNextAvailablePort, updateUser, getUserById } from './db.js';

const docker = new Dockerode();

export interface ContainerInfo {
  containerId: string;
  port: number;
}

export async function startContainer(
  userId: string,
  messenger: string,
  googleAccessToken: string | null,
  googleRefreshToken: string | null,
): Promise<ContainerInfo> {
  const port = getNextAvailablePort(CONTAINER_PORT_START);
  const containerName = `nanoclaw-${userId.slice(0, 8)}`;

  const storeName = `nanoclaw-${userId.slice(0, 8)}-store`;
  const dataName = `nanoclaw-${userId.slice(0, 8)}-data`;

  const env = [
    `MESSENGER=${messenger}`,
    `GATEWAY_URL=http://host.docker.internal:${GATEWAY_PORT}`,
    `USER_ID=${userId}`,
    `API_PORT=${port}`,
  ];
  if (googleAccessToken) env.push(`GOOGLE_ACCESS_TOKEN=${googleAccessToken}`);
  if (googleRefreshToken) env.push(`GOOGLE_REFRESH_TOKEN=${googleRefreshToken}`);

  const container = await docker.createContainer({
    Image: NANOCLAW_IMAGE,
    name: containerName,
    Env: env,
    HostConfig: {
      PortBindings: {
        [`${port}/tcp`]: [{ HostPort: `${port}` }],
      },
      Binds: [
        `${storeName}:/app/store`,
        `${dataName}:/app/data`,
      ],
    },
    ExposedPorts: {
      [`${port}/tcp`]: {},
    },
  });

  await container.start();

  updateUser(userId, {
    container_id: containerName,
    container_port: port,
    status: 'active',
  });

  console.log(`Started container ${containerName} on port ${port} for user ${userId}`);
  return { containerId: containerName, port };
}

export async function stopContainer(userId: string): Promise<void> {
  const user = getUserById(userId);
  if (!user?.container_id) return;

  try {
    const container = docker.getContainer(user.container_id);
    await container.stop({ t: 5 });
    await container.remove();
    console.log(`Stopped container ${user.container_id}`);
  } catch (err) {
    console.warn(`Failed to stop container ${user.container_id}:`, err);
  }

  updateUser(userId, {
    container_id: null,
    container_port: null,
    status: 'paused',
  });
}

export async function healthCheck(userId: string): Promise<boolean> {
  const user = getUserById(userId);
  if (!user?.container_port) return false;

  try {
    const res = await fetch(`http://localhost:${user.container_port}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}
