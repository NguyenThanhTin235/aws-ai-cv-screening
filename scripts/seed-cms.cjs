const path = require('path');
const { DynamoDBClient } = require(path.resolve(__dirname, '../backend/node_modules/@aws-sdk/client-dynamodb'));
const { DynamoDBDocumentClient, PutCommand } = require(path.resolve(__dirname, '../backend/node_modules/@aws-sdk/lib-dynamodb'));

const TABLE_NAME = process.env.TABLE_NAME || 'cv-portal-dev-main-table';
const REGION = process.env.AWS_REGION || 'us-east-1';
const ADMIN_SUB = '24480418-2051-7020-843c-74c2686e4f62';

const client = new DynamoDBClient({ region: REGION });
const docClient = DynamoDBDocumentClient.from(client);

const SEED_ARTICLES = [
  // ============================================================================
  // BLOG (5 PUBLISHED + 1 DRAFT)
  // ============================================================================
  {
    articleId: 'art_seed_blog_01',
    category: 'BLOG',
    title: 'Xu hướng tuyển dụng Cloud và DevOps tại Việt Nam năm 2026',
    slug: 'xu-huong-tuyen-dung-cloud-va-devops-tai-viet-nam-nam-2026',
    summary:
      'Nhu cầu nhân sự vận hành hạ tầng AWS, Kubernetes và tự động hóa CI/CD tiếp tục tăng mạnh ở nhóm doanh nghiệp tài chính và công nghệ.',
    content: [
      'Trong năm 2026, thị trường tuyển dụng công nghệ tại Việt Nam ghi nhận sự dịch chuyển rõ rệt từ phát triển ứng dụng đơn thuần sang tối ưu chi phí vận hành và độ tin cậy trên nền tảng đám mây.',
      'Các doanh nghiệp vừa và lớn ưu tiên ứng viên nắm vững kiến trúc Serverless (AWS Lambda, DynamoDB, API Gateway), hạ tầng dạng mã (AWS CDK, Terraform) và quy trình kiểm soát bảo mật tích hợp ngay trong pipeline CI/CD.',
      'Bên cạnh năng lực kỹ thuật, khả năng phân tích bài toán chi phí (FinOps) và thiết kế hệ thống chịu lỗi cao là điểm cộng lớn giúp ứng viên nổi bật ở vòng phỏng vấn chuyên sâu.'
    ].join('\n\n'),
    tags: ['Cloud', 'DevOps', 'Thị trường IT', 'AWS'],
    status: 'PUBLISHED',
    authorName: 'Ban biên tập CloudJob',
    updatedAt: '2026-12-01T09:00:00.000Z'
  },
  {
    articleId: 'art_seed_blog_02',
    category: 'BLOG',
    title: 'Báo cáo mức lương kỹ sư AWS và Cloud Architect năm 2026',
    slug: 'bao-cao-muc-luong-ky-su-aws-va-cloud-architect-nam-2026',
    summary:
      'Tổng hợp khung thu nhập tham chiếu theo cấp bậc Junior, Middle, Senior và Lead Architect tại Hà Nội và TP. Hồ Chí Minh.',
    content: [
      'Theo thống kê từ các vị trí tuyển dụng trên hệ thống CloudJob, mức thu nhập của kỹ sư Cloud có sự phân hóa rõ theo kinh nghiệm thực chiến và chứng chỉ chuyên môn.',
      'Ở cấp bậc Sơ cấp (Junior, 1-2 năm kinh nghiệm), mức lương phổ biến dao động từ 18 đến 28 triệu đồng/tháng. Cấp bậc Trung cấp (Middle, 2-4 năm) đạt mức 30 đến 48 triệu đồng/tháng.',
      'Đối với Kỹ sư Cao cấp (Senior) và Kiến trúc sư Giải pháp (Solutions Architect), thu nhập thường từ 50 đến 90 triệu đồng/tháng tùy theo quy mô hệ thống và năng lực ngoại ngữ.'
    ].join('\n\n'),
    tags: ['Mức lương', 'AWS', 'Cloud Architect'],
    status: 'PUBLISHED',
    authorName: 'Phòng Nghiên cứu Thị trường',
    updatedAt: '2026-11-29T14:30:00.000Z'
  },
  {
    articleId: 'art_seed_blog_03',
    category: 'BLOG',
    title: 'Kiến trúc Pure Serverless giúp doanh nghiệp tiết kiệm chi phí hạ tầng như thế nào',
    slug: 'kien-truc-pure-serverless-tiet-kiem-chi-phi-ha-tang',
    summary:
      'Phân tích mô hình Zero-VPC và thanh toán theo lượt thực thi trên AWS Lambda, SQS và DynamoDB.',
    content: [
      'Việc duy trì các cụm máy chủ chạy 24/7 hoặc NAT Gateway thường chiếm phần lớn chi phí cố định đối với các hệ thống có lưu lượng truy cập biến động theo giờ.',
      'Khi chuyển sang mô hình Pure Serverless với API Gateway, AWS Lambda và DynamoDB On-Demand, hệ thống chỉ phát sinh chi phí khi có yêu cầu thực tế từ người dùng.',
      'Kết hợp thêm hàng đợi SQS và Step Functions giúp tách biệt tác vụ nặng như xử lý AI hay xuất báo cáo, đảm bảo trải nghiệm phản hồi tức thì mà vẫn giữ ngân sách vận hành ở mức tối ưu.'
    ].join('\n\n'),
    tags: ['Serverless', 'FinOps', 'AWS Lambda', 'DynamoDB'],
    status: 'PUBLISHED',
    authorName: 'Đội ngũ Kiến trúc CloudJob',
    updatedAt: '2026-11-26T10:15:00.000Z'
  },
  {
    articleId: 'art_seed_blog_04',
    category: 'BLOG',
    title: 'Ứng dụng AI Bedrock trong sàng lọc hồ sơ minh bạch (Human-in-the-loop)',
    slug: 'ung-dung-ai-bedrock-trong-sang-loc-ho-so-minh-bach',
    summary:
      'Cách kết hợp ma trận chấm điểm 100 điểm của AI với quy trình thẩm định của nhà tuyển dụng để giảm thiên vị.',
    content: [
      'Trí tuệ nhân tạo hỗ trợ rút ngắn thời gian đọc hàng trăm hồ sơ mỗi ngày, nhưng quyết định tuyển dụng cuối cùng luôn cần sự giám sát và đánh giá của con người.',
      'Tại CloudJob, mô hình AI chấm điểm dựa trên 4 nhóm tiêu chí rõ ràng gồm Kỹ năng, Kinh nghiệm, Học vấn và Yếu tố phù hợp văn hóa, đồng thời loại bỏ thông tin định danh nhạy cảm (PII) trước khi phân tích.',
      'Nhà tuyển dụng nhận được báo cáo giải trình chi tiết kèm gợi ý khoảng trống kỹ năng (Skill Gap) để đưa ra quyết định khách quan và công bằng hơn cho ứng viên.'
    ].join('\n\n'),
    tags: ['AI', 'Bedrock', 'Tuyển dụng', 'Human-in-the-loop'],
    status: 'PUBLISHED',
    authorName: 'Ban biên tập CloudJob',
    updatedAt: '2026-11-22T08:45:00.000Z'
  },
  {
    articleId: 'art_seed_blog_05',
    category: 'BLOG',
    title: 'Tuân thủ bảo vệ dữ liệu cá nhân trong tuyển dụng trực tuyến theo NĐ 13/2023',
    slug: 'tuan-thu-bao-ve-du-lieu-ca-nhan-trong-tuyen-dung-truc-tuyen',
    summary:
      'Những nguyên tắc cốt lõi về đồng thuận (Consent), ẩn danh hóa dữ liệu và quyền yêu cầu xóa hồ sơ của ứng viên.',
    content: [
      'Hồ sơ ứng tuyển chứa nhiều dữ liệu cá nhân quan trọng như họ tên, số điện thoại, email, lịch sử công tác và học vấn.',
      'Nền tảng tuyển dụng hiện đại cần cung cấp cơ chế đồng thuận minh bạch trước khi AI phân tích CV hoặc lưu vào kho tài năng, đồng thời cho phép ứng viên rút đơn và gửi yêu cầu xóa/ẩn danh hóa dữ liệu bất cứ lúc nào.',
      'Việc ghi nhận nhật ký truy cập (Audit Trail) mỗi khi tệp CV gốc được mở xem cũng là yêu cầu quan trọng để bảo vệ quyền riêng tư.'
    ].join('\n\n'),
    tags: ['Bảo mật', 'Pháp lý', 'Dữ liệu cá nhân'],
    status: 'PUBLISHED',
    authorName: 'Bộ phận Tuân thủ CloudJob',
    updatedAt: '2026-11-18T11:20:00.000Z'
  },
  {
    articleId: 'art_seed_blog_06',
    category: 'BLOG',
    title: 'Phân tích nhu cầu Kubernetes và Platform Engineering quý 4/2026 (Bản nháp)',
    slug: 'phan-tich-nhu-cau-kubernetes-va-platform-engineering-quy-4-2026',
    summary:
      'Bản nháp tổng hợp số liệu tuyển dụng Platform Engineer tại các công ty sản phẩm phần mềm.',
    content: [
      'Bài viết đang trong quá trình hoàn thiện số liệu khảo sát từ các doanh nghiệp đối tác.',
      'Nội dung sẽ tập trung vào EKS, GitOps với ArgoCD và quan sát hệ thống (Observability) với OpenTelemetry.'
    ].join('\n\n'),
    tags: ['Kubernetes', 'Platform Engineering'],
    status: 'DRAFT',
    authorName: 'Ban biên tập CloudJob',
    updatedAt: '2026-12-01T16:00:00.000Z'
  },

  // ============================================================================
  // HANDBOOK / CẨM NANG (5 PUBLISHED + 1 DRAFT)
  // ============================================================================
  {
    articleId: 'art_seed_handbook_01',
    category: 'HANDBOOK',
    title: 'Hướng dẫn viết CV kỹ thuật chuẩn ATS và đạt điểm cao với AI Rubric',
    slug: 'huong-dan-viet-cv-ky-thuat-chuan-ats-va-ai-rubric',
    summary:
      'Quy tắc trình bày CV PDF một cột rõ ràng, dùng từ khóa công nghệ chính xác và lượng hóa kết quả dự án.',
    content: [
      '1. Sử dụng bố cục một cột, font chữ phổ thông và xuất tệp định dạng PDF văn bản (tránh xuất dạng ảnh scan) để hệ thống trích xuất nội dung chính xác 100%.',
      '2. Đặt tên kỹ năng đúng chuẩn ngành (ví dụ: AWS Lambda, DynamoDB, TypeScript, Kubernetes, Terraform) thay vì viết tắt khó hiểu.',
      '3. Với mỗi kinh nghiệm làm việc, hãy mô tả theo cấu trúc: Bối cảnh -> Giải pháp kỹ thuật bạn trực tiếp thực hiện -> Kết quả định lượng (ví dụ: giảm 40% độ trễ API hoặc tiết kiệm 35% chi phí AWS hàng tháng).'
    ].join('\n\n'),
    tags: ['CV', 'ATS', 'AI Rubric', 'Ứng viên'],
    status: 'PUBLISHED',
    authorName: 'Cố vấn Nghề nghiệp CloudJob',
    updatedAt: '2026-12-01T08:30:00.000Z'
  },
  {
    articleId: 'art_seed_handbook_02',
    category: 'HANDBOOK',
    title: 'Bộ câu hỏi phỏng vấn AWS Solutions Architect thường gặp và cách trả lời',
    slug: 'bo-cau-hoi-phong-van-aws-solutions-architect-thuong-gap',
    summary:
      'Tổng hợp các tình huống thiết kế High Availability, bảo mật IAM, tối ưu DynamoDB và xử lý sự cố hàng đợi SQS/DLQ.',
    content: [
      'Câu hỏi 1: Khi nào nên chọn DynamoDB thay cho RDS Aurora? Hãy phân tích dựa trên mô hình truy cập (Access Patterns), độ trễ ổn định ở quy mô lớn và chi phí kết nối VPC.',
      'Câu hỏi 2: Cách xử lý thông điệp lỗi trong luồng bất đồng bộ? Trình bày cơ chế Redrive Policy từ SQS chính sang Dead-Letter Queue (DLQ), cảnh báo CloudWatch Alarm và quy trình thử lại an toàn (Idempotency).',
      'Câu hỏi 3: Nguyên tắc tối thiểu đặc quyền (Least Privilege) trong IAM được áp dụng như thế nào cho Lambda Function?'
    ].join('\n\n'),
    tags: ['Phỏng vấn', 'AWS', 'Solutions Architect'],
    status: 'PUBLISHED',
    authorName: 'Đội ngũ Kỹ thuật CloudJob',
    updatedAt: '2026-11-28T15:10:00.000Z'
  },
  {
    articleId: 'art_seed_handbook_03',
    category: 'HANDBOOK',
    title: 'Lộ trình chuyển đổi từ Backend Developer sang Cloud & DevOps Engineer',
    slug: 'lo-trinh-chuyen-doi-tu-backend-developer-sang-cloud-devops',
    summary:
      'Từng bước làm chủ Linux, Docker, CI/CD, hạ tầng AWS cốt lõi và Infrastructure as Code trong 12 tuần.',
    content: [
      'Giai đoạn 1 (Tuần 1-4): Củng cố kiến thức mạng máy tính (DNS, HTTP/HTTPS, TLS, VPC, Subnet), Linux CLI và đóng gói ứng dụng bằng Docker.',
      'Giai đoạn 2 (Tuần 5-8): Thực hành triển khai dịch vụ trên AWS gồm IAM, S3, CloudFront, API Gateway, Lambda và DynamoDB.',
      'Giai đoạn 3 (Tuần 9-12): Tự động hóa toàn bộ hạ tầng bằng AWS CDK hoặc Terraform, thiết lập giám sát log/metric trên CloudWatch và hoàn thiện ít nhất 2 dự án thực tế đưa vào CV.'
    ].join('\n\n'),
    tags: ['Lộ trình', 'Backend', 'DevOps', 'Cloud Engineer'],
    status: 'PUBLISHED',
    authorName: 'Cố vấn Nghề nghiệp CloudJob',
    updatedAt: '2026-11-25T09:40:00.000Z'
  },
  {
    articleId: 'art_seed_handbook_04',
    category: 'HANDBOOK',
    title: 'Cách khắc phục khoảng trống kỹ năng (Skill Gap) sau khi nhận báo cáo AI',
    slug: 'cach-khac-phuc-khoang-trong-ky-nang-skill-gap',
    summary:
      'Tận dụng danh sách kỹ năng còn thiếu từ báo cáo đánh giá CV để bổ sung dự án thực hành đúng trọng tâm vị trí ứng tuyển.',
    content: [
      'Khi điểm AI Rubric chưa đạt ngưỡng Rất phù hợp, phần Gợi ý cải thiện kỹ năng (Skill Gap) sẽ chỉ ra chính xác những công nghệ hoặc kinh nghiệm cốt lõi mà nhà tuyển dụng đang ưu tiên.',
      'Thay vì học dàn trải nhiều công cụ mới cùng lúc, hãy chọn 2 kỹ năng quan trọng nhất trong mô tả công việc (JD) và xây dựng một module nhỏ chứng minh khả năng áp dụng thực tế.',
      'Sau khi cập nhật lại CV với dự án và từ khóa mới, bạn có thể tải phiên bản CV mới lên Kho CV để ứng tuyển hiệu quả hơn.'
    ].join('\n\n'),
    tags: ['Skill Gap', 'CV', 'Phát triển bản thân'],
    status: 'PUBLISHED',
    authorName: 'Ban biên tập CloudJob',
    updatedAt: '2026-11-20T13:05:00.000Z'
  },
  {
    articleId: 'art_seed_handbook_05',
    category: 'HANDBOOK',
    title: 'Checklist chuẩn bị trước buổi phỏng vấn System Design vị trí Senior',
    slug: 'checklist-chuan-bi-phong-van-system-design-senior',
    summary:
      'Các bước làm rõ yêu cầu chức năng, ước lượng lưu lượng, thiết kế luồng dữ liệu và xử lý nút thắt cổ chai.',
    content: [
      'Bước 1: Dành 5 phút đầu đặt câu hỏi làm rõ yêu cầu chức năng (Functional) và phi chức năng (Non-functional) như độ trễ mục tiêu, lượng người dùng đồng thời và mức độ sẵn sàng.',
      'Bước 2: Phác thảo kiến trúc tổng quan từ Client -> CDN/API Gateway -> Tầng xử lý -> Cơ sở dữ liệu và hàng đợi bất đồng bộ.',
      'Bước 3: Chủ động phân tích điểm nghẽn (bottleneck), chiến lược cache, phân vùng dữ liệu (Partition Key) và phương án giám sát cảnh báo khi vận hành thực tế.'
    ].join('\n\n'),
    tags: ['System Design', 'Senior', 'Phỏng vấn'],
    status: 'PUBLISHED',
    authorName: 'Đội ngũ Kỹ thuật CloudJob',
    updatedAt: '2026-11-15T10:00:00.000Z'
  },
  {
    articleId: 'art_seed_handbook_06',
    category: 'HANDBOOK',
    title: 'Cẩm nang thương lượng mức lương và phúc lợi cho kỹ sư phần mềm (Bản nháp)',
    slug: 'cam-nang-thuong-luong-muc-luong-va-phuc-loi-ky-su-phan-mem',
    summary:
      'Bản nháp hướng dẫn cách đánh giá tổng thu nhập (Total Compensation) và trao đổi chuyên nghiệp khi nhận thư mời nhận việc.',
    content: [
      'Bài viết đang được hoàn thiện với các ví dụ thực tế về lương cơ bản, thưởng hiệu suất và phụ cấp chứng chỉ công nghệ.'
    ].join('\n\n'),
    tags: ['Thương lượng lương', 'Offer'],
    status: 'DRAFT',
    authorName: 'Cố vấn Nghề nghiệp CloudJob',
    updatedAt: '2026-12-01T17:15:00.000Z'
  }
];

async function main() {
  console.log(`[SEED-CMS] Bat dau nap ${SEED_ARTICLES.length} bai viet vao bang ${TABLE_NAME} (${REGION})...`);
  for (const art of SEED_ARTICLES) {
    const item = {
      PK: 'CMS#ARTICLE',
      SK: `${art.category}#${art.articleId}`,
      GSI1PK: `CMS#CATEGORY#${art.category}`,
      GSI1SK: `${art.status}#${art.updatedAt}`,
      entityType: 'CMS_ARTICLE',
      articleId: art.articleId,
      category: art.category,
      title: art.title,
      slug: art.slug,
      summary: art.summary,
      content: art.content,
      tags: art.tags,
      status: art.status,
      authorName: art.authorName,
      createdBy: ADMIN_SUB,
      createdAt: art.updatedAt,
      updatedAt: art.updatedAt
    };

    await docClient.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
    console.log(`[OK] ${art.category} | ${art.status} | ${art.articleId} - ${art.title}`);
  }
  console.log('[SEED-CMS] Hoan tat nap du lieu mau cho Blog va Cam nang.');
}

main().catch((err) => {
  console.error('[SEED-CMS ERROR]', err);
  process.exit(1);
});
