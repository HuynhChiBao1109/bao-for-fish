pipeline {
    agent any

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
    }

    environment {
        APP_NAME = 'bao-for-fish'
        DEPLOY_DIR = '/home/b4f/bao-for-fish'
        DEPLOY_BRANCH = 'main'
        COMPOSE_FILE = '/home/b4f/bao-for-fish/docker-compose.yml'
        BACKEND_IMAGE = 'bao-for-fish-backend'
        FRONTEND_IMAGE = 'bao-for-fish-frontend'
    }

    stages {
        stage('Pull source') {
            steps {
                sh '''
                    set -eu

                    if [ ! -d "$DEPLOY_DIR/.git" ]; then
                        echo "$DEPLOY_DIR is not a Git repository"
                        echo "Clone the repository into this directory before running Jenkins"
                        exit 1
                    fi

                    git -c safe.directory="$DEPLOY_DIR" \
                        -C "$DEPLOY_DIR" \
                        checkout "$DEPLOY_BRANCH"

                    git -c safe.directory="$DEPLOY_DIR" \
                        -C "$DEPLOY_DIR" \
                        pull --ff-only origin "$DEPLOY_BRANCH"
                '''
            }
        }

        stage('Validate') {
            steps {
                sh '''
                    set -eu

                    git --version
                    docker --version
                    docker info > /dev/null
                    docker compose version
                    cd "$DEPLOY_DIR"
                    docker compose --file "$COMPOSE_FILE" config --quiet
                '''
            }
        }

        stage('Test') {
            parallel {
                stage('Backend tests') {
                    steps {
                        sh '''
                            set -eu

                            docker build \
                                --pull \
                                --target builder \
                                --tag "$BACKEND_IMAGE:ci-$BUILD_NUMBER" \
                                "$DEPLOY_DIR/server"

                            docker run --rm \
                                "$BACKEND_IMAGE:ci-$BUILD_NUMBER" \
                                go test ./...
                        '''
                    }
                }

                stage('Frontend lint') {
                    steps {
                        sh '''
                            set -eu

                            docker build \
                                --pull \
                                --target builder \
                                --tag "$FRONTEND_IMAGE:ci-$BUILD_NUMBER" \
                                "$DEPLOY_DIR/client"

                            docker run --rm \
                                "$FRONTEND_IMAGE:ci-$BUILD_NUMBER" \
                                npm run lint
                        '''
                    }
                }
            }
        }

        stage('Build images') {
            steps {
                sh '''
                    set -eu

                    cd "$DEPLOY_DIR"
                    docker compose \
                        --file "$COMPOSE_FILE" \
                        build --pull backend frontend
                '''
            }
        }

        stage('Deploy') {
            steps {
                sh '''
                    set -eu

                    cd "$DEPLOY_DIR"
                    docker compose \
                        --file "$COMPOSE_FILE" \
                        up --detach --no-build --remove-orphans

                    docker compose \
                        --file "$COMPOSE_FILE" \
                        ps
                '''
            }
        }

        stage('Health check') {
            steps {
                sh '''
                    set -eu

                    cd "$DEPLOY_DIR"
                    wait_for_service() {
                        service="$1"
                        attempts="$2"
                        attempt=1

                        while [ "$attempt" -le "$attempts" ]; do
                            container_id=$(docker compose \
                                --file "$COMPOSE_FILE" \
                                ps --quiet "$service")

                            if [ -n "$container_id" ]; then
                                status=$(docker inspect \
                                    --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' \
                                    "$container_id")

                                if [ "$status" = 'healthy' ]; then
                                    echo "$service is healthy"
                                    return 0
                                fi

                                if [ "$status" = 'unhealthy' ] || [ "$status" = 'exited' ]; then
                                    echo "$service became $status"
                                    docker compose \
                                        --file "$COMPOSE_FILE" \
                                        logs --tail=200 "$service"
                                    return 1
                                fi

                                echo "Waiting for $service: $attempt/$attempts ($status)"
                            else
                                echo "Waiting for $service container: $attempt/$attempts"
                            fi

                            attempt=$((attempt + 1))
                            sleep 5
                        done

                        echo "$service health check timed out"
                        docker compose \
                            --file "$COMPOSE_FILE" \
                            logs --tail=200 "$service"
                        return 1
                    }

                    wait_for_service postgres 12
                    wait_for_service backend 24
                    wait_for_service frontend 12
                '''
            }
        }
    }

    post {
        success {
            echo 'BAO FOR FISH deployed successfully'
        }

        failure {
            echo 'BAO FOR FISH deployment failed; check the stage logs'
        }

        always {
            sh '''
                docker image rm "$BACKEND_IMAGE:ci-$BUILD_NUMBER" \
                    > /dev/null 2>&1 || true
                docker image rm "$FRONTEND_IMAGE:ci-$BUILD_NUMBER" \
                    > /dev/null 2>&1 || true
            '''
        }
    }
}
