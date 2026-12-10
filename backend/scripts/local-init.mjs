/**
 * Inicializa los servicios locales de Aru:
 * - 7 tablas DynamoDB con sus GSIs y TTL
 * - usuario local y banco de frases semilla
 * - bucket S3 local con CORS
 * - colas SQS principal y DLQ
 *
 * Uso:
 *   cd backend
 *   node scripts/local-init.mjs
 */

import {
  CreateTableCommand,
  DynamoDBClient,
  DescribeTableCommand,
  UpdateTimeToLiveCommand,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import {
  CreateBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';

const REGION = process.env.AWS_REGION || 'us-east-1';
const DYNAMODB_ENDPOINT = process.env.DYNAMODB_ENDPOINT || 'http://127.0.0.1:8000';
const LOCALSTACK_ENDPOINT = process.env.LOCALSTACK_ENDPOINT || 'http://127.0.0.1:4566';
const BUCKET = process.env.AUDIO_BUCKET_NAME || 'aru-audio-local';
const EXPORT_QUEUE = 'aru-export-queue-local';
const EXPORT_DLQ = 'aru-export-dlq-local';
const LOCAL_SUB = process.env.ARU_LOCAL_AUTH_SUB || 'local-user';
const LOCAL_USER_ID = '11111111-1111-4111-8111-111111111111';

process.env.AWS_ACCESS_KEY_ID ??= 'test';
process.env.AWS_SECRET_ACCESS_KEY ??= 'test';
process.env.AWS_REGION ??= REGION;

const ddb = DynamoDBDocumentClient.from(
  new DynamoDBClient({ endpoint: DYNAMODB_ENDPOINT, region: REGION }),
  { marshallOptions: { removeUndefinedValues: true } },
);
const s3 = new S3Client({
  endpoint: LOCALSTACK_ENDPOINT,
  region: REGION,
  forcePathStyle: true,
});
const sqs = new SQSClient({ endpoint: LOCALSTACK_ENDPOINT, region: REGION });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, label, attempts = 40, delayMs = 1000) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      await sleep(delayMs);
    }
  }
  throw new Error(`No se pudo inicializar ${label}: ${lastError?.message ?? lastError}`);
}

const table = (TableName, extra = {}) => ({
  TableName,
  BillingMode: 'PAY_PER_REQUEST',
  ...extra,
});

const TABLES = [
  table('Lexico_Base', {
    AttributeDefinitions: [
      { AttributeName: 'palabra_id', AttributeType: 'S' },
      { AttributeName: 'estado', AttributeType: 'S' },
      { AttributeName: 'creado_en', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'palabra_id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'estado-creado_en-index',
        KeySchema: [
          { AttributeName: 'estado', KeyType: 'HASH' },
          { AttributeName: 'creado_en', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  }),
  table('Usuarios', {
    AttributeDefinitions: [
      { AttributeName: 'user_id', AttributeType: 'S' },
      { AttributeName: 'cognito_sub', AttributeType: 'S' },
      { AttributeName: 'estado_verificacion', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'user_id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'cognito_sub-index',
        KeySchema: [{ AttributeName: 'cognito_sub', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
      },
      {
        IndexName: 'estado_verificacion-index',
        KeySchema: [{ AttributeName: 'estado_verificacion', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  }),
  table('Lotes', {
    AttributeDefinitions: [
      { AttributeName: 'lote_id', AttributeType: 'S' },
      { AttributeName: 'user_id', AttributeType: 'S' },
      { AttributeName: 'estado', AttributeType: 'S' },
      { AttributeName: 'ultima_actividad', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'lote_id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'user_id-estado-index',
        KeySchema: [
          { AttributeName: 'user_id', KeyType: 'HASH' },
          { AttributeName: 'estado', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
      {
        IndexName: 'estado-ultima_actividad-index',
        KeySchema: [
          { AttributeName: 'estado', KeyType: 'HASH' },
          { AttributeName: 'ultima_actividad', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  }),
  table('Asignaciones', {
    AttributeDefinitions: [
      { AttributeName: 'user_id', AttributeType: 'S' },
      { AttributeName: 'palabra_id', AttributeType: 'S' },
    ],
    KeySchema: [
      { AttributeName: 'user_id', KeyType: 'HASH' },
      { AttributeName: 'palabra_id', KeyType: 'RANGE' },
    ],
  }),
  table('Respuestas', {
    AttributeDefinitions: [
      { AttributeName: 'respuesta_id', AttributeType: 'S' },
      { AttributeName: 'estado_revision', AttributeType: 'S' },
      { AttributeName: 'timestamp', AttributeType: 'S' },
      { AttributeName: 'palabra_id', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'respuesta_id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'estado_revision-timestamp-index',
        KeySchema: [
          { AttributeName: 'estado_revision', KeyType: 'HASH' },
          { AttributeName: 'timestamp', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
      {
        IndexName: 'palabra_id-timestamp-index',
        KeySchema: [
          { AttributeName: 'palabra_id', KeyType: 'HASH' },
          { AttributeName: 'timestamp', KeyType: 'RANGE' },
        ],
        Projection: {
          ProjectionType: 'INCLUDE',
          NonKeyAttributes: ['speaker_uuid', 'estado_revision', 'traduccion_aymara'],
        },
      },
    ],
  }),
  table('Revisiones', {
    AttributeDefinitions: [
      { AttributeName: 'revision_id', AttributeType: 'S' },
      { AttributeName: 'respuesta_id', AttributeType: 'S' },
      { AttributeName: 'fecha', AttributeType: 'S' },
      { AttributeName: 'revisor_id', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'revision_id', KeyType: 'HASH' }],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'respuesta_id-fecha-index',
        KeySchema: [
          { AttributeName: 'respuesta_id', KeyType: 'HASH' },
          { AttributeName: 'fecha', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
      {
        IndexName: 'revisor_id-fecha-index',
        KeySchema: [
          { AttributeName: 'revisor_id', KeyType: 'HASH' },
          { AttributeName: 'fecha', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  }),
  table('Idempotency', {
    AttributeDefinitions: [{ AttributeName: 'idempotency_key', AttributeType: 'S' }],
    KeySchema: [{ AttributeName: 'idempotency_key', KeyType: 'HASH' }],
  }),
];

async function ensureTables() {
  for (const definition of TABLES) {
    try {
      await ddb.send(new CreateTableCommand(definition));
      console.log(`tabla creada: ${definition.TableName}`);
    } catch (error) {
      if (error?.name !== 'ResourceInUseException') throw error;
      console.log(`tabla ya existe: ${definition.TableName}`);
    }
    await waitFor(
      () =>
        ddb.send(new DescribeTableCommand({ TableName: definition.TableName })),
      definition.TableName,
      20,
      500,
    );
  }

  try {
    await ddb.send(
      new UpdateTimeToLiveCommand({
        TableName: 'Idempotency',
        TimeToLiveSpecification: { AttributeName: 'expires_at', Enabled: true },
      }),
    );
  } catch (error) {
    const message = String(error?.message ?? '');
    if (error?.name !== 'ValidationException' || !message.includes('TimeToLive is already enabled')) {
      throw error;
    }
  }
}

const BANK = [
  ['Buenos días.', 'Saludos', 'frase'],
  ['¿Cómo estás?', 'Saludos', 'frase'],
  ['Gracias por tu ayuda.', 'Saludos', 'frase'],
  ['Hasta mañana.', 'Saludos', 'frase'],
  ['casa', 'Hogar', 'palabra'],
  ['¿Dónde está tu casa?', 'Hogar', 'frase'],
  ['La puerta está abierta.', 'Hogar', 'frase'],
  ['Mi madre cocina papa.', 'Familia', 'frase'],
  ['Mi hermano trabaja en el campo.', 'Familia', 'frase'],
  ['abuela', 'Familia', 'palabra'],
  ['agua', 'Naturaleza', 'palabra'],
  ['El sol sale temprano.', 'Naturaleza', 'frase'],
  ['Hoy hace mucho frío.', 'Naturaleza', 'frase'],
  ['montaña', 'Naturaleza', 'palabra'],
  ['El lago es muy grande.', 'Naturaleza', 'frase'],
  ['Quiero comer quinua.', 'Comida', 'frase'],
  ['El pan está caliente.', 'Comida', 'frase'],
  ['chuño', 'Comida', 'palabra'],
  ['¿Cuánto cuesta esto?', 'Vida cotidiana', 'frase'],
  ['Vamos al mercado.', 'Vida cotidiana', 'frase'],
  ['Mañana iremos a la feria.', 'Vida cotidiana', 'frase'],
  ['No entiendo, repite por favor.', 'Vida cotidiana', 'frase'],
  ['Los niños juegan en la escuela.', 'Vida cotidiana', 'frase'],
  ['caminar', 'Verbos', 'palabra'],
  ['dormir', 'Verbos', 'palabra'],
  ['Estoy cansado.', 'Vida cotidiana', 'frase'],
  ['La llama come pasto.', 'Naturaleza', 'frase'],
  ['Mi padre teje un aguayo.', 'Familia', 'frase'],
  ['Tengo tres hijos.', 'Familia', 'frase'],
  ['Va a llover esta tarde.', 'Naturaleza', 'frase'],
];

function palabraId(index) {
  return `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

async function seedData() {
  const now = Date.now();
  const usuario = {
    user_id: LOCAL_USER_ID,
    cognito_sub: LOCAL_SUB,
    email: 'local@example.invalid',
    nombre: 'Usuario local',
    grupo: 'Collaborators',
    variante_dialectal: 'La Paz',
    consentimiento_version: '1.0',
    consentimiento_fecha: new Date(now).toISOString(),
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 1,
    total_aportes: 0,
    total_aprobados: 0,
    muestreo_contador: 0,
  };
  await ddb.send(new PutCommand({ TableName: 'Usuarios', Item: usuario }));
  console.log(`usuario local: ${LOCAL_SUB} (${LOCAL_USER_ID})`);

  for (let i = 0; i < BANK.length; i++) {
    const [texto_es, categoria, tipo] = BANK[i];
    await ddb.send(
      new PutCommand({
        TableName: 'Lexico_Base',
        Item: {
          palabra_id: palabraId(i + 1),
          texto_es,
          tipo,
          categoria,
          estado: 'pendiente',
          aprobadas_texto: 0,
          aprobadas_audio: 0,
          reservas_activas: 0,
          creado_en: new Date(now + i * 1000).toISOString(),
        },
      }),
    );
  }
  console.log(`lexico local: ${BANK.length} elementos`);
}

async function ensureBucket() {
  await waitFor(async () => {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
      console.log(`bucket creado: ${BUCKET}`);
    } catch (error) {
      if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(error?.name)) {
        throw error;
      }
      console.log(`bucket ya existe: ${BUCKET}`);
    }
  }, 'S3/LocalStack');

  await s3.send(
    new PutBucketCorsCommand({
      Bucket: BUCKET,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ['http://localhost:8080', 'http://127.0.0.1:8080', 'http://localhost:5173', 'http://127.0.0.1:5173'],
            AllowedMethods: ['POST', 'GET', 'PUT', 'HEAD'],
            AllowedHeaders: ['*'],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    }),
  );
  console.log(`CORS configurado para ${BUCKET}`);
}

async function ensureQueues() {
  await waitFor(async () => {
    const dlq = await sqs.send(
      new CreateQueueCommand({
        QueueName: EXPORT_DLQ,
        Attributes: { MessageRetentionPeriod: '86400' },
      }),
    );
    const dlqArn = (
      await sqs.send(
        new GetQueueAttributesCommand({
          QueueUrl: dlq.QueueUrl,
          AttributeNames: ['QueueArn'],
        }),
      )
    ).Attributes?.QueueArn;

    const main = await sqs.send(
      new CreateQueueCommand({
        QueueName: EXPORT_QUEUE,
        Attributes: {
          VisibilityTimeout: '1800',
          MessageRetentionPeriod: '86400',
          RedrivePolicy: JSON.stringify({
            deadLetterTargetArn: dlqArn,
            maxReceiveCount: 3,
          }),
        },
      }),
    );
    console.log(`cola principal: ${main.QueueUrl}`);
    console.log(`cola DLQ: ${dlq.QueueUrl}`);
  }, 'SQS/LocalStack');
}

async function main() {
  console.log(`DynamoDB Local: ${DYNAMODB_ENDPOINT}`);
  console.log(`LocalStack: ${LOCALSTACK_ENDPOINT}`);
  await waitFor(
    () => ddb.send(new DescribeTableCommand({ TableName: 'Usuarios' })).catch((error) => {
      if (error?.name === 'ResourceNotFoundException') return true;
      throw error;
    }),
    'DynamoDB Local',
  ).catch(async () => {
    // La tabla aún no existe; solo comprobamos conectividad.
    await ddb.send(new CreateTableCommand(TABLES[0])).catch((error) => {
      if (error?.name !== 'ResourceInUseException') throw error;
    });
  });

  await ensureTables();
  await seedData();
  await ensureBucket();
  await ensureQueues();
  console.log('Entorno local inicializado.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
